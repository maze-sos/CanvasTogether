/**
 * End-to-end sync check (Node 22 native WebSocket):
 * client A creates an object → client B must see it via Hocuspocus;
 * then the API history endpoint must contain logged updates with an actor.
 *
 * Usage: tsx scripts/sync-test.ts <slug> <tokenA> <tokenB>
 */
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

const [slug, tokenA, tokenB] = process.argv.slice(2);
const SYNC = process.env.SYNC_URL ?? "ws://localhost:3002";
const API = process.env.API_URL ?? "http://localhost:3001";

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

function waitFor(
  cond: () => boolean,
  ms: number,
  label: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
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

async function main() {
  const a = connect(tokenA);
  const b = connect(tokenB);

  await waitFor(
    () => a.provider.synced && b.provider.synced,
    10_000,
    "both synced",
  );
  console.log("✓ both clients authenticated and synced");

  const objectsA = a.doc.getMap<Y.Map<unknown>>("objects");
  const objectsB = b.doc.getMap<Y.Map<unknown>>("objects");

  const id = `test-${Date.now()}`;
  a.doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set("type", "sticky");
    m.set("x", 100);
    m.set("y", 200);
    const t = new Y.Text();
    t.insert(0, "hello from A");
    m.set("text", t);
    objectsA.set(id, m);
  });

  await waitFor(() => objectsB.has(id), 10_000, "B receives A's object");
  const received = objectsB.get(id)!;
  const text = (received.get("text") as Y.Text).toString();
  if (text !== "hello from A") throw new Error(`text mismatch: ${text}`);
  console.log("✓ object replicated A→B with Y.Text content intact");

  // B edits the same object concurrently — A must converge.
  b.doc.transact(() => {
    (objectsB.get(id) as Y.Map<unknown>).set("x", 555);
  });
  await waitFor(
    () => (objectsA.get(id) as Y.Map<unknown> | undefined)?.get("x") === 555,
    10_000,
    "A receives B's edit",
  );
  console.log("✓ concurrent edit B→A converged");

  // UpdateLog must have entries with an actor (audit trail / time travel).
  await new Promise((r) => setTimeout(r, 1500));
  const res = await fetch(`${API}/rooms/${slug}/history`, {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const history = (await res.json()) as {
    entries: Array<{ actorId: string | null; update: string }>;
  };
  if (history.entries.length === 0) throw new Error("UpdateLog is empty");
  const withActor = history.entries.filter((e) => e.actorId !== null);
  if (withActor.length === 0)
    throw new Error("no UpdateLog entries carry an actorId");
  console.log(
    `✓ update log has ${history.entries.length} entries (${withActor.length} with actor)`,
  );

  a.provider.destroy();
  b.provider.destroy();
  console.log("ALL SYNC CHECKS PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("SYNC TEST FAILED:", err.message);
  process.exit(1);
});
