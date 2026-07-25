import * as dotenv from "dotenv";
import { resolve } from "path";
dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();

import * as Sentry from "@sentry/node";
import { prisma } from "@rcic/db";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import * as Y from "yjs";
import { z } from "zod";

const env = z
  .object({
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    SENTRY_DSN: z.string().optional().or(z.literal("")),
    NODE_ENV: z.string().default("development"),
  })
  .parse(process.env);

if (env.SENTRY_DSN) {
  Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });
}

const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
const QUEUE = "maintenance";

/**
 * Snapshot compaction: merge the existing snapshot with the full update log
 * into a fresh DocSnapshot so cold room loads are one row, not a replay.
 * UpdateLog rows are NEVER deleted — they are the time-travel/audit source.
 * CRDT updates are idempotent, so re-applying everything is always safe.
 */
async function compactSnapshots(): Promise<string> {
  const rooms = await prisma.room.findMany({
    select: { id: true, slug: true, snapshot: { select: { updatedAt: true } } },
  });
  let compacted = 0;
  for (const room of rooms) {
    const latest = await prisma.updateLog.findFirst({
      where: { roomId: room.id },
      orderBy: { id: "desc" },
      select: { createdAt: true },
    });
    if (!latest) continue;
    if (room.snapshot && room.snapshot.updatedAt >= latest.createdAt) continue;

    const doc = new Y.Doc();
    const snap = await prisma.docSnapshot.findUnique({
      where: { roomId: room.id },
    });
    if (snap) Y.applyUpdate(doc, new Uint8Array(snap.state));

    // Page through the log to bound memory.
    let cursor = 0n;
    for (;;) {
      const page = await prisma.updateLog.findMany({
        where: { roomId: room.id, id: { gt: cursor } },
        orderBy: { id: "asc" },
        take: 1000,
        select: { id: true, update: true },
      });
      if (page.length === 0) break;
      for (const u of page) Y.applyUpdate(doc, new Uint8Array(u.update));
      cursor = page[page.length - 1].id;
    }

    const state = Buffer.from(Y.encodeStateAsUpdate(doc));
    await prisma.docSnapshot.upsert({
      where: { roomId: room.id },
      update: { state },
      create: { roomId: room.id, state },
    });
    doc.destroy();
    compacted++;
  }
  return `compacted ${compacted}/${rooms.length} rooms`;
}

const worker = new Worker(
  QUEUE,
  async (job) => {
    if (job.name === "compact-snapshots") return compactSnapshots();
    throw new Error(`unknown job: ${job.name}`);
  },
  { connection, concurrency: 1 },
);

worker.on("completed", (job, result) => console.log(`[${job.name}] ${result}`));
worker.on("failed", (job, err) => {
  console.error(`[${job?.name}] failed: ${err.message}`);
  if (env.SENTRY_DSN) Sentry.captureException(err);
});

async function main() {
  const queue = new Queue(QUEUE, { connection });
  await queue.upsertJobScheduler(
    "compact-snapshots-every-5m",
    {
      every: 5 * 60 * 1000,
    },
    {
      name: "compact-snapshots",
    },
  );
  await queue.close();
  console.log("worker ready — compaction scheduled every 5 minutes");
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received — closing worker…`);
  await worker.close();
  await prisma.$disconnect();
  connection.disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

main().catch((err) => {
  console.error("worker failed to start", err);
  process.exit(1);
});
