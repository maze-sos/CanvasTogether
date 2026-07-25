/**
 * Append-only UpdateLog writer.
 *
 * The log is the source of truth for time travel, the audit trail and disaster
 * recovery, so two properties matter more than write latency:
 *
 *  1. **Order.** Replay applies rows ordered by autoincrement id, so ids must
 *     ascend in the order updates happened. Every entry therefore goes through
 *     one queue drained by one loop — there is no direct-write fast path. (The
 *     previous design wrote straight to Postgres when the queue was empty and
 *     only buffered on failure, which inverted order whenever a write failed
 *     while a later one succeeded.)
 *  2. **Liveness.** A row that can never be inserted must not block every row
 *     behind it. Batches are retried per-entry to isolate a poison row, which
 *     is dropped (and reported) after a bounded number of attempts.
 *
 * Transient failures — Postgres restarting, connection pool exhausted — retry
 * indefinitely: pausing persistence is correct, losing history is not.
 */

export interface LogEntry {
  roomId: string;
  actorId: string | null;
  update: Buffer;
  createdAt: Date;
}

interface QueuedEntry extends LogEntry {
  attempts: number;
}

export interface LogWriterDeps {
  /** Bulk insert. Must preserve array order (Prisma's createMany does). */
  createMany(rows: LogEntry[]): Promise<unknown>;
  /** Single insert, used to isolate a failing row out of a failing batch. */
  createOne(row: LogEntry): Promise<unknown>;
  /** Called when an entry is abandoned. Wire this to Sentry. */
  onDrop(reason: string, entry: LogEntry, err: unknown): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
}

export interface LogWriterOptions {
  maxQueue?: number;
  batchSize?: number;
  /** Attempts allowed for an entry whose error is definitely permanent. */
  maxPermanentAttempts?: number;
  /**
   * Attempts allowed for an entry with an unclassified error *once the queue is
   * full*. Until the queue fills, unknown errors retry forever (an outage must
   * not cost us history); once it is full, holding the head hostage is what
   * costs us history, so the head is eventually abandoned.
   */
  maxStuckAttempts?: number;
  retryDelayMs?: number;
}

/**
 * Prisma error codes that will never succeed on retry: the row itself is
 * invalid. Anything else (connection refused, timeout, pool exhausted, unknown)
 * is treated as transient.
 */
const PERMANENT_PRISMA_CODES = new Set([
  "P2000", // value too long for column
  "P2002", // unique constraint violation
  "P2003", // foreign key constraint violation
  "P2004", // generic constraint failure
  "P2011", // null constraint violation
  "P2012", // missing required value
  "P2019", // input error
  "P2020", // value out of range
]);

function isPermanent(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === "string" && PERMANENT_PRISMA_CODES.has(code)) return true;
  // PrismaClientValidationError carries no code and never becomes valid.
  return (
    (err as { name?: unknown } | null)?.name === "PrismaClientValidationError"
  );
}

function strip(entry: QueuedEntry): LogEntry {
  return {
    roomId: entry.roomId,
    actorId: entry.actorId,
    update: entry.update,
    createdAt: entry.createdAt,
  };
}

export class UpdateLogWriter {
  private readonly queue: QueuedEntry[] = [];
  private readonly maxQueue: number;
  private readonly batchSize: number;
  private readonly maxPermanentAttempts: number;
  private readonly maxStuckAttempts: number;
  private readonly retryDelayMs: number;

  private draining: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private atCapacity = false;
  private droppedWhileFull = 0;

  constructor(
    private readonly deps: LogWriterDeps,
    options: LogWriterOptions = {},
  ) {
    this.maxQueue = options.maxQueue ?? 10_000;
    this.batchSize = options.batchSize ?? 500;
    this.maxPermanentAttempts = options.maxPermanentAttempts ?? 3;
    this.maxStuckAttempts = options.maxStuckAttempts ?? 20;
    this.retryDelayMs = options.retryDelayMs ?? 2_000;
  }

  /** Queue depth — exposed for health reporting and tests. */
  get pending(): number {
    return this.queue.length;
  }

  /** Entries abandoned because the queue was full. Never resets. */
  get dropped(): number {
    return this.droppedWhileFull;
  }

  enqueue(entry: LogEntry): void {
    if (this.stopped) return;
    if (this.queue.length >= this.maxQueue) {
      this.droppedWhileFull += 1;
      if (!this.atCapacity) {
        this.atCapacity = true;
        this.deps.onDrop("queue-full", entry, new Error("log queue full"));
        this.deps.warn(
          "update log queue full — newest entries are being dropped",
          { maxQueue: this.maxQueue },
        );
      }
      return;
    }
    this.queue.push({ ...entry, attempts: 0 });
    void this.drain();
  }

  /**
   * Drain until the queue is empty or a failure forces a retry.
   *
   * Concurrent callers share the in-flight run rather than being turned away,
   * so awaiting this always means "the current drain has finished" — which is
   * what makes the shutdown flush trustworthy.
   */
  drain(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.draining) return this.draining;
    const run = this.runDrain().finally(() => {
      this.draining = null;
    });
    this.draining = run;
    return run;
  }

  private async runDrain(): Promise<void> {
    // After a batch failure we walk that batch one row at a time, because a
    // batch fails as a unit and so says nothing about which row is bad.
    let singlesRemaining = 0;
    while (this.queue.length > 0) {
      if (singlesRemaining > 0) {
        singlesRemaining -= 1;
        if (!(await this.drainHead())) return;
        continue;
      }
      const batch = this.queue.slice(0, this.batchSize);
      try {
        await this.deps.createMany(batch.map(strip));
        this.queue.splice(0, batch.length);
        this.onProgress();
      } catch {
        singlesRemaining = batch.length;
      }
    }
  }

  /** @returns false when draining must stop and retry later. */
  private async drainHead(): Promise<boolean> {
    const head = this.queue[0];
    if (!head) return true;
    try {
      await this.deps.createOne(strip(head));
      this.queue.shift();
      this.onProgress();
      return true;
    } catch (err) {
      head.attempts += 1;
      const permanent = isPermanent(err);
      const limit = permanent
        ? this.maxPermanentAttempts
        : this.atCapacity
          ? this.maxStuckAttempts
          : Infinity;

      if (head.attempts >= limit) {
        this.queue.shift();
        this.deps.onDrop(
          permanent ? "permanent-error" : "stuck-head",
          strip(head),
          err,
        );
        this.deps.warn("dropped an update log entry", {
          roomId: head.roomId,
          actorId: head.actorId,
          attempts: head.attempts,
          permanent,
          error: (err as Error).message,
        });
        return true; // keep draining — the blockage is cleared
      }

      this.deps.warn("update log write failed — buffering", {
        pending: this.queue.length,
        attempts: head.attempts,
        permanent,
        error: (err as Error).message,
      });
      this.scheduleRetry();
      return false;
    }
  }

  private onProgress(): void {
    if (this.atCapacity && this.queue.length < this.maxQueue) {
      this.atCapacity = false;
      this.deps.info("update log queue recovered", {
        droppedWhileFull: this.droppedWhileFull,
      });
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.stopped) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.drain();
    }, this.retryDelayMs);
    // Don't hold the process open just to retry a write.
    this.retryTimer.unref?.();
  }

  /**
   * Best-effort final drain on shutdown. Bounded so SIGTERM can't hang forever
   * when Postgres is the thing that's down.
   */
  async flush(timeoutMs = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.queue.length > 0 && Date.now() < deadline) {
      const before = this.queue.length;
      await this.drain();
      if (this.queue.length === before) break; // no progress — stop trying
    }
    if (this.queue.length > 0) {
      this.deps.warn("shutting down with unflushed update log entries", {
        pending: this.queue.length,
      });
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}
