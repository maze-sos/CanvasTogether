import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LogEntry, LogWriterDeps } from "./log-writer";
import { UpdateLogWriter } from "./log-writer";

/** Fake Postgres: records inserted rows in order, with programmable failures. */
function makeDeps() {
  const inserted: LogEntry[] = [];
  const dropped: { reason: string; entry: LogEntry }[] = [];
  /** key = roomId, value = how many more inserts of that row should fail */
  const failures = new Map<string, { count: number; error: Error }>();

  const maybeFail = (row: LogEntry) => {
    const f = failures.get(row.roomId);
    if (!f || f.count === 0) return;
    f.count -= 1;
    throw f.error;
  };

  const deps: LogWriterDeps = {
    createMany: async (rows) => {
      // Batches are all-or-nothing, exactly like Prisma's createMany.
      for (const row of rows) maybeFail(row);
      inserted.push(...rows);
    },
    createOne: async (row) => {
      maybeFail(row);
      inserted.push(row);
    },
    onDrop: (reason, entry) => dropped.push({ reason, entry }),
    warn: () => undefined,
    info: () => undefined,
  };

  return { deps, inserted, dropped, failures };
}

function entry(roomId: string, n: number): LogEntry {
  return {
    roomId,
    actorId: "user-1",
    update: Buffer.from([n]),
    createdAt: new Date(2026, 0, 1, 0, 0, n),
  };
}

const permanent = () =>
  Object.assign(new Error("FK violation"), { code: "P2003" });
const transient = () =>
  Object.assign(new Error("connection refused"), { code: "P1001" });

describe("UpdateLogWriter", () => {
  let fixture: ReturnType<typeof makeDeps>;

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = makeDeps();
  });

  it("inserts entries in enqueue order", async () => {
    const writer = new UpdateLogWriter(fixture.deps, { batchSize: 2 });
    for (let i = 1; i <= 5; i++) writer.enqueue(entry("room", i));
    await writer.drain();

    expect(fixture.inserted.map((e) => e.update[0])).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps order when an in-flight write fails and a later one would succeed", async () => {
    // The exact regression this class exists to prevent. The old writer wrote
    // directly to Postgres whenever its buffer was empty and only buffered on
    // failure. So while entry 1's insert was still in flight (buffer still
    // empty), entry 2 took the same direct path, succeeded first, and entry 1
    // was flushed afterwards with a higher autoincrement id — inverting replay
    // order. One queue drained by one loop makes that impossible.
    let releaseFirst: (() => void) | undefined;
    const inserted: number[] = [];
    let firstAttempt = true;

    const writer = new UpdateLogWriter(
      {
        createMany: async (rows) => {
          if (firstAttempt) {
            firstAttempt = false;
            await new Promise<void>((resolve) => {
              releaseFirst = resolve;
            });
            throw transient();
          }
          for (const row of rows) inserted.push(row.update[0]);
        },
        createOne: async (row) => {
          inserted.push(row.update[0]);
        },
        onDrop: () => undefined,
        warn: () => undefined,
        info: () => undefined,
      },
      { batchSize: 1, retryDelayMs: 10 },
    );

    writer.enqueue(entry("room", 1)); // starts, then blocks mid-write
    await Promise.resolve();
    writer.enqueue(entry("room", 2)); // arrives while entry 1 is in flight

    releaseFirst!(); // entry 1's insert now fails
    await vi.advanceTimersByTimeAsync(50);

    expect(inserted).toEqual([1, 2]);
  });

  it("retries transient failures indefinitely without dropping", async () => {
    const writer = new UpdateLogWriter(fixture.deps, {
      batchSize: 5,
      retryDelayMs: 10,
    });
    fixture.failures.set("room", { count: 6, error: transient() });

    writer.enqueue(entry("room", 1));
    await writer.drain();
    await vi.advanceTimersByTimeAsync(200);

    expect(fixture.dropped).toHaveLength(0);
    expect(fixture.inserted.map((e) => e.update[0])).toEqual([1]);
  });

  it("drops a permanently-failing entry after the attempt limit, then continues", async () => {
    // A poison row (e.g. actorId referencing a deleted user) used to block every
    // subsequent write forever.
    const writer = new UpdateLogWriter(fixture.deps, {
      batchSize: 5,
      retryDelayMs: 10,
      maxPermanentAttempts: 3,
    });
    fixture.failures.set("poison", { count: Infinity, error: permanent() });

    writer.enqueue(entry("poison", 1));
    writer.enqueue(entry("room", 2));
    await writer.drain();
    await vi.advanceTimersByTimeAsync(100);

    expect(fixture.dropped).toHaveLength(1);
    expect(fixture.dropped[0].reason).toBe("permanent-error");
    expect(fixture.dropped[0].entry.roomId).toBe("poison");
    // The healthy entry behind it still gets written.
    expect(fixture.inserted.map((e) => e.roomId)).toEqual(["room"]);
  });

  it("isolates one bad row out of a large batch", async () => {
    const writer = new UpdateLogWriter(fixture.deps, {
      batchSize: 10,
      retryDelayMs: 10,
      maxPermanentAttempts: 1,
    });
    fixture.failures.set("poison", { count: Infinity, error: permanent() });

    writer.enqueue(entry("room", 1));
    writer.enqueue(entry("poison", 2));
    writer.enqueue(entry("room", 3));
    await writer.drain();
    await vi.advanceTimersByTimeAsync(100);

    expect(fixture.inserted.map((e) => e.update[0])).toEqual([1, 3]);
    expect(fixture.dropped).toHaveLength(1);
  });

  it("drops newest and reports once when the queue is full", async () => {
    const writer = new UpdateLogWriter(fixture.deps, {
      maxQueue: 2,
      retryDelayMs: 1_000,
    });
    fixture.failures.set("room", { count: Infinity, error: transient() });

    writer.enqueue(entry("room", 1));
    await writer.drain(); // fails, queue stays occupied
    writer.enqueue(entry("room", 2));
    writer.enqueue(entry("room", 3)); // queue full → dropped
    writer.enqueue(entry("room", 4)); // dropped, but only reported once

    expect(writer.dropped).toBe(2);
    expect(
      fixture.dropped.filter((d) => d.reason === "queue-full"),
    ).toHaveLength(1);
  });

  it("flush gives up rather than hanging when the database stays down", async () => {
    const writer = new UpdateLogWriter(fixture.deps, { retryDelayMs: 10 });
    fixture.failures.set("room", { count: Infinity, error: transient() });
    writer.enqueue(entry("room", 1));

    const done = writer.flush(50);
    await vi.advanceTimersByTimeAsync(100);
    await expect(done).resolves.toBeUndefined();
    expect(writer.pending).toBe(1);
  });
});
