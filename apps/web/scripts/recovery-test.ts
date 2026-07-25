/**
 * After a sync-server restart, a fresh client must receive the room state
 * from the Postgres snapshot (extension-database recovery), and a client
 * with a bad token must be rejected.
 *
 * Usage: tsx scripts/recovery-test.ts <slug> <goodToken>
 */
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

const [slug, token] = process.argv.slice(2);
const SYNC = process.env.SYNC_URL ?? "ws://localhost:3002";

async function main() {
  // 1) bad token → rejected
  const badDoc = new Y.Doc();
  let rejected = false;
  const bad = new HocuspocusProvider({
    url: SYNC,
    name: slug,
    document: badDoc,
    token: "not-a-real-token",
    onAuthenticationFailed: () => {
      rejected = true;
    },
  });
  await new Promise((r) => setTimeout(r, 3000));
  if (!rejected) throw new Error("bad token was NOT rejected");
  bad.destroy();
  console.log("✓ invalid JWT rejected by sync server");

  // 2) good token → state recovered from snapshot after restart
  const doc = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: SYNC,
    name: slug,
    document: doc,
    token,
  });
  const t0 = Date.now();
  while (!provider.synced) {
    if (Date.now() - t0 > 10_000) throw new Error("sync timeout after restart");
    await new Promise((r) => setTimeout(r, 100));
  }
  const objects = doc.getMap<Y.Map<unknown>>("objects");
  if (objects.size === 0) throw new Error("no objects recovered from snapshot");
  let sticky = 0;
  objects.forEach((m) => {
    if (m.get("type") === "sticky") sticky++;
  });
  console.log(
    `✓ recovered ${objects.size} objects (${sticky} sticky) from Postgres snapshot`,
  );
  provider.destroy();
  console.log("RECOVERY CHECKS PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("RECOVERY TEST FAILED:", err.message);
  process.exit(1);
});
