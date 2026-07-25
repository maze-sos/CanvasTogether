import { env } from "./env";
import * as Sentry from "@sentry/node";

if (env.SENTRY_DSN) {
  Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });
}

import { Database } from "@hocuspocus/extension-database";
import { Server } from "@hocuspocus/server";
import { prisma } from "@rcic/db";
import { LIMITS } from "@rcic/shared";
import * as jwt from "jsonwebtoken";

interface ConnUser {
  id: string;
  username: string;
  color: string;
}

// documentName === room slug. Small cache so the per-update log hook doesn't
// pay a room lookup on every keystroke.
const roomIdCache = new Map<string, string>();
async function roomIdForSlug(slug: string): Promise<string | null> {
  const cached = roomIdCache.get(slug);
  if (cached) return cached;
  const room = await prisma.room.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!room) return null;
  if (roomIdCache.size >= 10_000) roomIdCache.clear(); // bound memory
  roomIdCache.set(slug, room.id);
  return room.id;
}

// ---------------------------------------------------------------------------
// UpdateLog write buffer. A Postgres blip must not silently drop entries from
// the time-travel/audit log: failed writes queue here (original timestamps
// preserved) and drain FIFO once the database is back. While the buffer is
// non-empty, new writes append to it instead of racing ahead — otherwise
// replay order would corrupt on recovery.
// ---------------------------------------------------------------------------
interface PendingLog {
  roomId: string;
  actorId: string | null;
  update: Buffer;
  createdAt: Date;
}
const MAX_PENDING_LOGS = 10_000; // ~ tens of MB worst case; oldest kept
const pendingLogs: PendingLog[] = [];
let flushing = false;

function enqueueLog(entry: PendingLog) {
  if (pendingLogs.length >= MAX_PENDING_LOGS) {
    console.warn("update log buffer full — dropping newest entry");
    return;
  }
  pendingLogs.push(entry);
}

async function writeLog(entry: PendingLog) {
  if (pendingLogs.length > 0) {
    enqueueLog(entry); // preserve order behind the queued backlog
    return;
  }
  try {
    await prisma.updateLog.create({ data: entry });
  } catch (err) {
    console.warn(
      `update log write failed — buffering: ${(err as Error).message}`,
    );
    enqueueLog(entry);
  }
}

async function flushPendingLogs(): Promise<void> {
  if (flushing || pendingLogs.length === 0) return;
  flushing = true;
  try {
    while (pendingLogs.length > 0) {
      // createMany inserts in array order → autoincrement ids keep replay order.
      const batch = pendingLogs.slice(0, 500);
      await prisma.updateLog.createMany({ data: batch });
      pendingLogs.splice(0, batch.length);
      console.log(`flushed ${batch.length} buffered log entries`);
    }
  } catch {
    // still down — retry on the next tick
  } finally {
    flushing = false;
  }
}
const flushTimer = setInterval(() => void flushPendingLogs(), 5_000);

const server = Server.configure({
  port: env.SYNC_PORT,
  name: "rcic-sync",

  extensions: [
    // Recovery system: state is reloaded from Postgres on restart, flushed on
    // change (debounced) and on shutdown. Live rooms survive a Postgres outage —
    // only persistence pauses (writes below swallow errors on purpose).
    new Database({
      fetch: async ({ documentName }) => {
        const roomId = await roomIdForSlug(documentName);
        if (!roomId) return null;
        const snap = await prisma.docSnapshot.findUnique({ where: { roomId } });
        return snap ? new Uint8Array(snap.state) : null;
      },
      store: async ({ documentName, state }) => {
        const roomId = await roomIdForSlug(documentName);
        if (!roomId) return;
        await prisma.docSnapshot
          .upsert({
            where: { roomId },
            update: { state },
            create: { roomId, state },
          })
          .catch((err) =>
            console.warn(`snapshot store failed: ${err.message}`),
          );
      },
    }),
  ],

  async onAuthenticate({ token, documentName, instance }) {
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
    } catch {
      throw new Error("Unauthorized: invalid or expired token");
    }
    if (typeof payload.sub !== "string")
      throw new Error("Unauthorized: bad token");

    const roomId = await roomIdForSlug(documentName);
    if (!roomId) throw new Error("Room does not exist");

    const doc = instance.documents.get(documentName);
    if (doc && doc.getConnectionsCount() >= LIMITS.MAX_CONNECTIONS_PER_ROOM) {
      throw new Error("Room is full");
    }

    const user: ConnUser = {
      id: payload.sub,
      username: (payload.username as string) ?? "guest",
      color: (payload.color as string) ?? "#3b82f6",
    };
    return { user };
  },

  // Server-side abuse backstop: well-behaved clients stop at
  // MAX_OBJECTS_PER_ROOM themselves; a doc pushed well past it means someone
  // is bypassing the client. Reject their messages before they are applied
  // (throwing here drops the offending connection).
  async beforeHandleMessage({ document, documentName }) {
    const size = document.getMap("objects").size;
    if (size > LIMITS.MAX_OBJECTS_PER_ROOM + 100) {
      console.warn(`room ${documentName} over hard object cap (${size})`);
      throw new Error("Object limit exceeded");
    }
  },

  // Append every incremental update to the append-only log (time travel +
  // audit trail). Attached after initial load so the snapshot itself is never
  // re-logged. Awareness (cursors, physics deltas) never reaches this path.
  async afterLoadDocument({ document, documentName }) {
    const roomId = await roomIdForSlug(documentName);
    if (!roomId) return;
    document.on("update", (update: Uint8Array, origin: unknown) => {
      const actorId =
        (origin as { context?: { user?: ConnUser } } | null)?.context?.user
          ?.id ?? null;
      void writeLog({
        roomId,
        actorId,
        update: Buffer.from(update),
        createdAt: new Date(),
      });
    });
  },

  // Non-WebSocket HTTP requests: serve /health for uptime monitoring.
  async onRequest({ request, response }) {
    if (request.url === "/health") {
      const db = await prisma.$queryRaw`SELECT 1`.then(
        () => true,
        () => false,
      );
      const body = JSON.stringify({
        status: "ok", // live collaboration works even if db is false
        db,
        uptime: Math.round(process.uptime()),
      });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(body);
      return Promise.reject(); // short-circuit: handled here
    }
  },
});

// Graceful shutdown: flush every open doc through extension-database before
// exit, or each redeploy silently drops the last seconds of edits.
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received — flushing documents…`);
  clearInterval(flushTimer);
  try {
    await server.destroy();
    await flushPendingLogs(); // drain any buffered log entries before exit
    await prisma.$disconnect();
    console.log("sync: clean shutdown complete");
  } catch (err) {
    console.error("sync: shutdown error", err);
  } finally {
    process.exit(0);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

server
  .listen()
  .then(() => console.log(`sync listening on :${env.SYNC_PORT}`))
  .catch((err) => {
    console.error("sync failed to start", err);
    process.exit(1);
  });
