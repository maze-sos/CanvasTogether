import { prisma } from "@rcic/db";
import type { ObjectStore } from "@rcic/storage";
import * as Sentry from "@sentry/node";
import { mergeUpdates, planCompaction } from "./compact";
import { log } from "./logger";

const LOG_PAGE_SIZE = 1000;

/**
 * Snapshot compaction: fold new UpdateLog rows into DocSnapshot so cold room
 * loads are one row read instead of a replay. UpdateLog rows are NEVER deleted —
 * they are the time-travel/audit source.
 *
 * Two correctness properties, both of which the first version lacked:
 *
 *  - **Incremental.** A high-water mark per room (CompactionState) means each run
 *    applies only log rows written since the last one. The old version replayed
 *    every room's entire history every five minutes, so job cost grew forever.
 *
 *  - **Never clobbers a fresher snapshot.** The sync process writes DocSnapshot
 *    too (debounced, from live memory). This job reads, spends time merging, then
 *    writes — a window in which sync can persist newer state. The write is
 *    therefore conditional on `updatedAt` still being what we read; if it moved,
 *    sync won, and we discard our merge without advancing the high-water mark.
 *    That is always safe: sync's snapshot is the full live document, so it is a
 *    superset of anything we just built.
 */
export async function compactSnapshots(): Promise<string> {
  const rooms = await prisma.room.findMany({
    select: { id: true, slug: true },
  });
  let compacted = 0;
  let skipped = 0;
  let contended = 0;

  for (const room of rooms) {
    const [newest, state] = await Promise.all([
      prisma.updateLog.findFirst({
        where: { roomId: room.id },
        orderBy: { id: "desc" },
        select: { id: true },
      }),
      prisma.compactionState.findUnique({ where: { roomId: room.id } }),
    ]);

    const plan = planCompaction(
      newest?.id ?? null,
      state?.lastAppliedLogId ?? null,
    );
    if (plan.skip) {
      skipped++;
      continue;
    }

    const snapshot = await prisma.docSnapshot.findUnique({
      where: { roomId: room.id },
      select: { state: true, updatedAt: true },
    });

    // Page through the log to bound memory.
    let cursor = plan.fromLogId;
    let highest = plan.fromLogId;
    let merged: Buffer | null = snapshot ? Buffer.from(snapshot.state) : null;
    for (;;) {
      const page = await prisma.updateLog.findMany({
        where: { roomId: room.id, id: { gt: cursor } },
        orderBy: { id: "asc" },
        take: LOG_PAGE_SIZE,
        select: { id: true, update: true },
      });
      if (page.length === 0) break;
      merged = mergeUpdates(
        merged,
        page.map((row) => new Uint8Array(row.update)),
      );
      cursor = page[page.length - 1].id;
      highest = cursor;
    }
    if (!merged) continue;

    const wrote = await writeSnapshot(room.id, merged, snapshot?.updatedAt);
    if (!wrote) {
      // sync persisted newer state while we were merging — its version wins and
      // the high-water mark stays put so the next run retries.
      contended++;
      log.debug(
        { slug: room.slug },
        "snapshot write skipped — newer state won",
      );
      continue;
    }

    await prisma.compactionState.upsert({
      where: { roomId: room.id },
      update: { lastAppliedLogId: highest },
      create: { roomId: room.id, lastAppliedLogId: highest },
    });
    compacted++;
  }

  return `compacted ${compacted}, skipped ${skipped}, contended ${contended} of ${rooms.length} rooms`;
}

/**
 * Conditional snapshot write.
 * @returns false when another writer got there first.
 */
async function writeSnapshot(
  roomId: string,
  state: Buffer,
  readStamp: Date | undefined,
): Promise<boolean> {
  if (readStamp === undefined) {
    try {
      await prisma.docSnapshot.create({ data: { roomId, state } });
      return true;
    } catch (err) {
      // P2002: sync created the row in the meantime — its state is fresher.
      if ((err as { code?: string }).code === "P2002") return false;
      throw err;
    }
  }
  const { count } = await prisma.docSnapshot.updateMany({
    where: { roomId, updatedAt: readStamp },
    data: { state },
  });
  return count > 0;
}

const PENDING_ASSET_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Assets are recorded before their presigned upload happens, so an abandoned
 * upload leaves a `pending` row and possibly a partial object. Nothing used to
 * reconcile either. This removes pending rows older than a day, deleting the
 * object first so we never drop the only pointer to a stored blob.
 */
export async function gcPendingAssets(store: ObjectStore): Promise<string> {
  const stale = await prisma.asset.findMany({
    where: {
      status: "pending",
      createdAt: { lt: new Date(Date.now() - PENDING_ASSET_TTL_MS) },
    },
    select: { id: true, key: true },
    take: 500,
  });

  let removed = 0;
  let claimed = 0;
  for (const asset of stale) {
    try {
      // The upload may have succeeded with the confirm call lost (network drop,
      // tab closed). Keep those: the object exists and a canvas may reference it.
      const head = await store.head(asset.key);
      if (head) {
        await prisma.asset.update({
          where: { id: asset.id },
          data: { status: "ready", size: head.size },
        });
        claimed++;
        continue;
      }
      await prisma.asset.delete({ where: { id: asset.id } });
      removed++;
    } catch (err) {
      // Leave the row for the next run rather than losing track of the object.
      log.warn(
        { assetId: asset.id, error: (err as Error).message },
        "asset gc failed for one row",
      );
      Sentry.captureException(err, { tags: { component: "asset-gc" } });
    }
  }
  return `asset gc: ${removed} removed, ${claimed} confirmed-late, ${stale.length} examined`;
}
