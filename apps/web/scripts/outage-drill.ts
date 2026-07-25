/**
 * Resilience drill: prove the claims in ARCHITECTURE.md against the running
 * stack rather than trusting them.
 *
 *   1. Collaboration continues while Postgres is down (state lives in the sync
 *      process's memory).
 *   2. /health/ready reports 503 while it is down, and 200 again after.
 *   3. Update-log entries written during the outage are persisted afterwards,
 *      in the order they happened — the property the write queue exists for.
 *
 * Usage: tsx scripts/outage-drill.ts <slug> <tokenA> <tokenB>
 * Requires: docker compose stack running, `docker` on PATH.
 */
import { HocuspocusProvider } from "@hocuspocus/provider";
import { execFile } from "child_process";
import { promisify } from "util";
import * as Y from "yjs";

const run = promisify(execFile);

const [slug, tokenA, tokenB] = process.argv.slice(2);
const SYNC = process.env.SYNC_URL ?? "ws://localhost:3002";
const API = process.env.API_URL ?? "http://localhost:3001";
const PG_CONTAINER = process.env.PG_CONTAINER ?? "rcic-postgres-1";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function connect(token: string) {
  const doc = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: SYNC,
    name: slug,
    document: doc,
    token,
  });
  return { doc, provider };
}

function waitFor(cond: () => boolean, ms: number, label: string) {
  return new Promise<void>((resolve, reject) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (cond()) {
        clearInterval(iv);
        resolve();
      } else if (Date.now() - t0 > ms) {
        clearInterval(iv);
        reject(new Error(`timeout: ${label}`));
      }
    }, 100);
  });
}

async function healthStatus(url: string): Promise<number> {
  try {
    const res = await fetch(url);
    return res.status;
  } catch {
    return 0;
  }
}

async function history(token: string) {
  const entries: { id: string; createdAt: string }[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page++) {
    const url: string = `${API}/rooms/${slug}/history${cursor ? `?cursor=${cursor}` : ""}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as {
      entries: { id: string; createdAt: string }[];
      nextCursor: string | null;
    };
    entries.push(...body.entries);
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return entries;
}

async function main() {
  const a = connect(tokenA);
  const b = connect(tokenB);
  await waitFor(
    () => a.provider.synced && b.provider.synced,
    15_000,
    "both synced",
  );
  console.log("✓ both clients connected");

  const objectsA = a.doc.getMap<Y.Map<unknown>>("objects");
  const objectsB = b.doc.getMap<Y.Map<unknown>>("objects");
  const before = (await history(tokenA)).length;

  console.log(`\n— stopping ${PG_CONTAINER} —`);
  await run("docker", ["stop", PG_CONTAINER]);
  await sleep(2_000);

  const apiReady = await healthStatus(`${API}/health/ready`);
  const syncReady = await healthStatus(
    `${SYNC.replace("ws://", "http://")}/health/ready`,
  );
  const apiLive = await healthStatus(`${API}/health/live`);
  console.log(
    `  api /health/ready → ${apiReady} (want 503), sync → ${syncReady} (want 503), api /health/live → ${apiLive} (want 200)`,
  );
  if (apiReady !== 503 || syncReady !== 503 || apiLive !== 200) {
    throw new Error("health endpoints did not report the outage correctly");
  }
  console.log("✓ readiness reports the outage; liveness stays up");

  // Collaboration during the outage.
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const id = `drill-${Date.now()}-${i}`;
    ids.push(id);
    a.doc.transact(() => {
      const m = new Y.Map<unknown>();
      m.set("type", "sticky");
      m.set("seq", i);
      objectsA.set(id, m);
    });
    await sleep(120);
  }
  await waitFor(
    () => ids.every((id) => objectsB.has(id)),
    10_000,
    "B receives edits made during the outage",
  );
  console.log(`✓ ${ids.length} edits replicated A→B with Postgres down`);

  console.log(`\n— starting ${PG_CONTAINER} —`);
  await run("docker", ["start", PG_CONTAINER]);
  for (let i = 0; i < 60; i++) {
    if ((await healthStatus(`${API}/health/ready`)) === 200) break;
    await sleep(1_000);
  }
  console.log("✓ readiness recovered");

  // Give the writer's retry timer time to drain the queue.
  await sleep(8_000);

  const after = await history(tokenA);
  const written = after.length - before;
  console.log(`✓ update log grew by ${written} entries after recovery`);
  if (written < ids.length) {
    throw new Error(
      `expected at least ${ids.length} buffered entries to be persisted, saw ${written}`,
    );
  }

  // The whole point of the single-queue design: ids ascend in the order the
  // updates happened, so replay is coherent.
  const idsAsc = after.map((e) => BigInt(e.id));
  const sorted = [...idsAsc].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  if (idsAsc.join() !== sorted.join()) {
    throw new Error("update log ids are not monotonic — replay order broken");
  }

  // Only the rows this run produced. Rooms seeded or edited before the write
  // queue existed can contain genuinely out-of-order rows (the old writer let a
  // failed insert land after a later successful one) and no amount of correct
  // behaviour now will reorder history.
  const fresh = after.slice(before);
  const times = fresh.map((e) => Date.parse(e.createdAt));
  const inversions = times.filter((t, i) => i > 0 && t < times[i - 1]).length;
  console.log(
    `✓ ids monotonic; ${inversions} timestamp inversions among the ${fresh.length} entries written across the outage (0 expected)`,
  );
  if (inversions > 0) {
    throw new Error("entries were persisted out of order");
  }

  const legacyTimes = after
    .slice(0, before)
    .map((e) => Date.parse(e.createdAt));
  const legacyInversions = legacyTimes.filter(
    (t, i) => i > 0 && t < legacyTimes[i - 1],
  ).length;
  if (legacyInversions > 0) {
    console.log(
      `  (note: ${legacyInversions} pre-existing inversions in older rows — written before the queue existed)`,
    );
  }

  a.provider.destroy();
  b.provider.destroy();
  console.log("\nALL OUTAGE CHECKS PASSED");
  process.exit(0);
}

main().catch(async (err) => {
  console.error("OUTAGE DRILL FAILED:", err.message);
  await run("docker", ["start", PG_CONTAINER]).catch(() => undefined);
  process.exit(1);
});
