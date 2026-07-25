import * as Y from "yjs";

/**
 * Pure core of snapshot compaction, split out from the job so it can be tested
 * without a database.
 *
 * Folds a batch of Yjs updates onto a base snapshot and returns the merged
 * state. CRDT updates are idempotent and commutative, so re-applying an update
 * that is already in the base is harmless — that is what makes the incremental
 * high-water-mark approach safe even if a log id is processed twice.
 */
export function mergeUpdates(
  base: Uint8Array | null,
  updates: Uint8Array[],
): Buffer {
  const doc = new Y.Doc();
  try {
    if (base) Y.applyUpdate(doc, base);
    for (const update of updates) Y.applyUpdate(doc, update);
    return Buffer.from(Y.encodeStateAsUpdate(doc));
  } finally {
    doc.destroy();
  }
}

export interface CompactionPlan {
  /** Nothing new in the log since the last run. */
  skip: boolean;
  /** Exclusive lower bound for the log page query. */
  fromLogId: bigint;
}

/**
 * Decides whether a room needs compacting, comparing log ids rather than
 * timestamps.
 *
 * The previous version compared `DocSnapshot.updatedAt` (written by whichever
 * process stored last) against `UpdateLog.createdAt` (stamped by the sync
 * process). Those clocks belong to different processes, and a buffered log entry
 * keeps its original timestamp when it is finally flushed, so a room that did
 * need compacting could be skipped. Ids are monotonic and assigned by Postgres.
 */
export function planCompaction(
  maxLogId: bigint | null,
  lastAppliedLogId: bigint | null,
): CompactionPlan {
  const from = lastAppliedLogId ?? 0n;
  if (maxLogId === null || maxLogId <= from)
    return { skip: true, fromLogId: from };
  return { skip: false, fromLogId: from };
}
