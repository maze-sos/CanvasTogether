// Must be first: Sentry has to initialise before prisma/bullmq/ioredis load.
import "./instrument";

import { prisma } from "@rcic/db";
import { ObjectStore } from "@rcic/storage";
import * as Sentry from "@sentry/node";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { env } from "./env";
import { compactSnapshots, gcPendingAssets } from "./jobs";
import { log } from "./logger";

const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on("error", (err) =>
  log.warn({ error: err.message }, "redis connection error"),
);

const QUEUE = "maintenance";

const store = new ObjectStore({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  accessKey: env.S3_ACCESS_KEY,
  secretKey: env.S3_SECRET_KEY,
  bucket: env.S3_BUCKET,
  publicUrl: env.S3_PUBLIC_URL,
});

const worker = new Worker(
  QUEUE,
  async (job) => {
    switch (job.name) {
      case "compact-snapshots":
        return compactSnapshots();
      case "gc-assets":
        return gcPendingAssets(store);
      default:
        throw new Error(`unknown job: ${job.name}`);
    }
  },
  { connection, concurrency: 1 },
);

worker.on("completed", (job, result) =>
  log.info({ job: job.name }, String(result)),
);
worker.on("failed", (job, err) => {
  log.error({ job: job?.name, error: err.message }, "job failed");
  Sentry.captureException(err, { tags: { job: job?.name ?? "unknown" } });
});

async function main() {
  const queue = new Queue(QUEUE, {
    connection,
    // BullMQ defaults to a single attempt with no backoff and unbounded
    // retention: a transient Postgres blip used to mean the run was simply lost.
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 500 },
    },
  });
  await queue.upsertJobScheduler(
    "compact-snapshots-every-5m",
    { every: 5 * 60 * 1000 },
    { name: "compact-snapshots" },
  );
  await queue.upsertJobScheduler(
    "gc-assets-hourly",
    { every: 60 * 60 * 1000 },
    { name: "gc-assets" },
  );
  await queue.close();
  log.info("worker ready — compaction every 5m, asset gc hourly");
}

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal }, "closing worker");
  try {
    await worker.close();
    await prisma.$disconnect();
    connection.disconnect();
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

main().catch((err) => {
  log.error({ err }, "worker failed to start");
  process.exit(1);
});
