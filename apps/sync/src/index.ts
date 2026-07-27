// Must be first: Sentry has to initialise before hocuspocus/prisma/ws load.
import "./instrument";

import { Database } from "@hocuspocus/extension-database";
import { Server } from "@hocuspocus/server";
import { prisma } from "@rcic/db";
import { LIMITS } from "@rcic/shared";
import * as Sentry from "@sentry/node";
import * as jwt from "jsonwebtoken";
import { env } from "./env";
import { UpdateLogWriter } from "./log-writer";
import { log } from "./logger";
import { PendingConnections } from "./pending-connections";
import { parseHandshakeToken, resolveAccess } from "./permissions";
import { TtlCache } from "./ttl-cache";
import * as Y from "yjs";

interface ConnUser {
  id: string;
  username: string;
  color: string;
}

// documentName === room slug.
const rooms = new TtlCache(async (slug) => {
  const room = await prisma.room.findUnique({
    where: { slug },
    select: { id: true },
  });
  return room?.id ?? null;
});

// Existence of the JWT subject is checked on connect (see onAuthenticate): a
// valid token for a deleted user would otherwise produce UpdateLog rows that can
// never be inserted (actorId FK), which used to wedge the whole write queue.
const knownUsers = new TtlCache(async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  return user?.id ?? null;
});

const logWriter = new UpdateLogWriter({
  createMany: (rows) => prisma.updateLog.createMany({ data: rows }),
  createOne: (row) => prisma.updateLog.create({ data: row }),
  onDrop: (reason, entry, err) => {
    Sentry.captureException(err, {
      tags: { component: "update-log", reason },
      extra: { roomId: entry.roomId, actorId: entry.actorId },
    });
  },
  warn: (msg, meta) => log.warn(meta ?? {}, msg),
  info: (msg, meta) => log.info(meta ?? {}, msg),
});

const pending = new PendingConnections();

// The hard object cap is an abuse backstop, not a hot-path check: counting the
// objects map on every inbound message means walking it for every cursor move
// too. Once per second per document is enough to catch a client bypassing the
// client-side limit.
const OBJECT_CAP_CHECK_MS = 1_000;
const lastCapCheck = new Map<string, number>();

const server = Server.configure({
  port: env.SYNC_PORT,
  name: "rcic-sync",
  // Signals are handled below so the log-writer drain happens after documents
  // are flushed; hocuspocus' own handler would race that ordering.
  stopOnSignals: false,

  extensions: [
    // Recovery system: state is reloaded from Postgres on restart, flushed on
    // change (debounced) and on shutdown. Live rooms survive a Postgres outage —
    // only persistence pauses (the store below fails soft on purpose).
    new Database({
      fetch: async ({ documentName }) => {
        const roomId = await rooms.get(documentName);
        if (!roomId) return null;
        const [snap, compaction] = await Promise.all([
          prisma.docSnapshot.findUnique({ where: { roomId } }),
          prisma.compactionState.findUnique({ where: { roomId } }),
        ]);

        const lastId = compaction?.lastAppliedLogId ?? 0n;
        const logs = await prisma.updateLog.findMany({
          where: { roomId, id: { gt: lastId } },
          orderBy: { id: "asc" },
          select: { update: true },
        });

        if (logs.length === 0) {
          return snap ? new Uint8Array(snap.state) : null;
        }

        const doc = new Y.Doc();
        try {
          if (snap) Y.applyUpdate(doc, new Uint8Array(snap.state));
          for (const l of logs) {
            Y.applyUpdate(doc, new Uint8Array(l.update));
          }
          return Y.encodeStateAsUpdate(doc);
        } finally {
          doc.destroy();
        }
      },
      store: async ({ documentName, state }) => {
        const roomId = await rooms.get(documentName);
        if (!roomId) return;
        try {
          await prisma.docSnapshot.upsert({
            where: { roomId },
            update: { state },
            create: { roomId, state },
          });
        } catch (err) {
          // A stale cached id (room recreated/deleted) fails the FK — drop it so
          // the next store re-resolves instead of retrying against a dead id.
          if ((err as { code?: string }).code === "P2003")
            rooms.invalidate(documentName);
          log.warn(
            { documentName, error: (err as Error).message },
            "snapshot store failed",
          );
        }
      },
    }),
  ],

  async onAuthenticate({
    token,
    documentName,
    instance,
    socketId,
    connection,
  }) {
    const handshake = parseHandshakeToken(token);
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(handshake.jwt, env.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
    } catch {
      throw new Error("Unauthorized: invalid or expired token");
    }
    if (typeof payload.sub !== "string")
      throw new Error("Unauthorized: bad token");
    // Refresh tokens are signed with a different secret, but reject the claim
    // explicitly so a misconfiguration can't turn one into a 30-day WS credential.
    if (payload.type) throw new Error("Unauthorized: wrong token type");

    pending.reserve(documentName, socketId);
    try {
      const userId = await knownUsers.get(payload.sub);
      if (!userId) throw new Error("Unauthorized: unknown user");

      const resolved = await resolveAccess(
        documentName,
        payload.sub,
        handshake.share,
      );
      if (!resolved) throw new Error("Room does not exist");
      if (resolved.access === "none") {
        throw new Error("Forbidden: no access to this file");
      }

      const doc = instance.documents.get(documentName);
      const established = doc ? doc.getConnectionsCount() : 0;
      if (
        established + pending.count(documentName, socketId) >=
        LIMITS.MAX_CONNECTIONS_PER_ROOM
      ) {
        throw new Error("Room is full");
      }

      // Viewers get a read-only socket: hocuspocus then refuses their sync
      // updates server-side. Hiding the edit controls in the UI is a courtesy;
      // this is the actual enforcement.
      if (resolved.access === "viewer") connection.readOnly = true;

      const user: ConnUser = {
        id: payload.sub,
        username: (payload.username as string) ?? "guest",
        color: (payload.color as string) ?? "#3b82f6",
      };
      return { user, access: resolved.access };
    } catch (err) {
      pending.release(documentName, socketId);
      throw err;
    }
  },

  // The reservation is held until the connection is actually registered on the
  // document, which is what makes the cap check above race-free.
  async connected({ documentName, socketId }) {
    pending.release(documentName, socketId);
  },

  // Server-side abuse backstop: well-behaved clients stop at
  // MAX_OBJECTS_PER_ROOM themselves; a doc pushed well past it means someone is
  // bypassing the client. Throwing here drops the offending connection.
  async beforeHandleMessage({ document, documentName }) {
    const now = Date.now();
    const checkedAt = lastCapCheck.get(documentName) ?? 0;
    if (now - checkedAt < OBJECT_CAP_CHECK_MS) return;
    lastCapCheck.set(documentName, now);

    const size = document.getMap("objects").size;
    if (size > LIMITS.MAX_OBJECTS_PER_ROOM + 100) {
      log.warn({ documentName, size }, "room over hard object cap");
      throw new Error("Object limit exceeded");
    }
  },

  // Append every incremental update to the append-only log (time travel +
  // audit trail). Attached after initial load so the snapshot itself is never
  // re-logged. Awareness (cursors, physics deltas) never reaches this path.
  async afterLoadDocument({ document, documentName }) {
    const roomId = await rooms.get(documentName);
    if (!roomId) return;
    document.on("update", (update: Uint8Array, origin: unknown) => {
      const actorId =
        (origin as { context?: { user?: ConnUser } } | null)?.context?.user
          ?.id ?? null;
      logWriter.enqueue({
        roomId,
        actorId,
        update: Buffer.from(update),
        createdAt: new Date(),
      });
    });
  },

  async beforeUnloadDocument({ documentName }) {
    lastCapCheck.delete(documentName);
  },

  // Non-WebSocket HTTP requests: health probes.
  async onRequest({ request, response }) {
    const url = request.url ?? "";
    if (!url.startsWith("/health")) return;

    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
      return Promise.reject(); // empty rejection = "handled here"
    };

    // Liveness: the process is up. Never depends on anything external —
    // restarting sync because Postgres blinked would drop every live room for
    // no reason (in-memory Y.Docs keep collaborating without a database).
    if (url === "/health/live") {
      return send(200, { status: "ok", uptime: Math.round(process.uptime()) });
    }

    const db = await prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    );

    // Readiness: can this instance take *new* traffic? Cold room loads read the
    // snapshot from Postgres, so without a database it cannot.
    if (url === "/health/ready") {
      return send(db ? 200 : 503, {
        status: db ? "ok" : "unavailable",
        db,
        pendingLogWrites: logWriter.pending,
      });
    }

    return send(200, {
      status: db ? "ok" : "degraded",
      db,
      pendingLogWrites: logWriter.pending,
      droppedLogWrites: logWriter.dropped,
      uptime: Math.round(process.uptime()),
    });
  },
});

// Graceful shutdown: flush every open doc through extension-database before
// exit, or each redeploy silently drops the last seconds of edits.
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal }, "shutting down — flushing documents");
  try {
    await server.destroy();
    await logWriter.flush(); // drain buffered log entries (bounded)
    logWriter.stop();
    await prisma.$disconnect();
    log.info("clean shutdown complete");
  } catch (err) {
    log.error({ err }, "shutdown error");
  } finally {
    await Sentry.flush(2_000).catch(() => undefined);
    process.exit(0);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

process.on("uncaughtException", (err) => {
  log.error({ err }, "uncaught exception");
  Sentry.captureException(err);
  void Sentry.flush(2_000).then(() => process.exit(1));
});
process.on("unhandledRejection", (reason) => {
  log.error({ reason }, "unhandled rejection");
  Sentry.captureException(reason);
});

server
  .listen()
  .then(() => log.info({ port: env.SYNC_PORT }, "sync listening"))
  .catch((err) => {
    log.error({ err }, "sync failed to start");
    process.exit(1);
  });
