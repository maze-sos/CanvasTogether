/**
 * Proves the sync server enforces permissions itself, rather than trusting the
 * UI to hide the edit controls.
 *
 *   1. A view-only share link receives live updates but its writes are dropped.
 *   2. An edit link can write.
 *   3. A stranger with no link cannot connect at all.
 *   4. Revoking a link locks out reconnects.
 *
 * Usage: tsx scripts/permissions-drill.ts
 * Requires: api + sync running against the compose stack.
 */
import { HocuspocusProvider } from "@hocuspocus/provider";
import { randomUUID } from "crypto";
import * as Y from "yjs";

const API = process.env.API_URL ?? "http://localhost:3001";
const SYNC = process.env.SYNC_URL ?? "ws://localhost:3002";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call<T>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  const { token, ...rest } = init;
  const res = await fetch(`${API}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(rest.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new Error(`${path} → ${res.status} ${await res.text()}`);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

async function newAccount() {
  const email = `drill-${randomUUID()}@example.test`;
  return call<{ accessToken: string; user: { id: string } }>("/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email,
      username: "Drill",
      password: "correct horse battery",
    }),
  });
}

function connect(slug: string, jwt: string, share?: string) {
  const doc = new Y.Doc();
  let denied = false;
  const provider = new HocuspocusProvider({
    url: SYNC,
    name: slug,
    document: doc,
    token: share ? JSON.stringify({ jwt, share }) : jwt,
    onAuthenticationFailed: () => {
      denied = true;
    },
  });
  return { doc, provider, isDenied: () => denied };
}

async function waitFor(cond: () => boolean, ms: number, label: string) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`);
    await sleep(100);
  }
}

async function main() {
  const owner = await newAccount();
  const stranger = await newAccount();

  const project = await call<{ id: string }>("/projects", {
    method: "POST",
    token: owner.accessToken,
    body: JSON.stringify({ name: "Permission drill" }),
  });
  const file = await call<{ id: string; slug: string }>(
    `/projects/${project.id}/files`,
    {
      method: "POST",
      token: owner.accessToken,
      body: JSON.stringify({ name: "Guarded file" }),
    },
  );
  console.log(`✓ owner created project + file (${file.slug})`);

  // --- 1. no link, no access ---------------------------------------------
  const blocked = connect(file.slug, stranger.accessToken);
  await sleep(2500);
  if (!blocked.isDenied()) {
    throw new Error("stranger without a link was allowed to connect");
  }
  blocked.provider.destroy();
  console.log("✓ stranger with no share link is rejected at the handshake");

  // --- 2. view link: reads yes, writes no --------------------------------
  const viewLink = await call<{ id: string; token: string }>(
    `/files/${file.id}/share-links`,
    {
      method: "POST",
      token: owner.accessToken,
      body: JSON.stringify({ permission: "view" }),
    },
  );

  const ownerConn = connect(file.slug, owner.accessToken);
  const viewerConn = connect(file.slug, stranger.accessToken, viewLink.token);
  await waitFor(
    () => ownerConn.provider.synced && viewerConn.provider.synced,
    15_000,
    "owner and viewer synced",
  );
  console.log("✓ view link connects");

  const ownerObjects = ownerConn.doc.getMap<Y.Map<unknown>>("objects");
  const viewerObjects = viewerConn.doc.getMap<Y.Map<unknown>>("objects");

  const ownerId = `owner-${Date.now()}`;
  ownerConn.doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set("type", "sticky");
    ownerObjects.set(ownerId, m);
  });
  await waitFor(
    () => viewerObjects.has(ownerId),
    10_000,
    "viewer receives owner's edit",
  );
  console.log("✓ viewer receives live updates");

  // The viewer writes locally; the server must not propagate it.
  const viewerId = `viewer-${Date.now()}`;
  viewerConn.doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set("type", "sticky");
    viewerObjects.set(viewerId, m);
  });
  await sleep(3000);
  if (ownerObjects.has(viewerId)) {
    throw new Error(
      "SECURITY: a view-only connection's write reached other clients",
    );
  }
  console.log("✓ viewer's write is refused by the server (not just the UI)");

  ownerConn.provider.destroy();
  viewerConn.provider.destroy();

  // --- 3. edit link can write --------------------------------------------
  const editLink = await call<{ id: string; token: string }>(
    `/files/${file.id}/share-links`,
    {
      method: "POST",
      token: owner.accessToken,
      body: JSON.stringify({ permission: "edit" }),
    },
  );
  const ownerConn2 = connect(file.slug, owner.accessToken);
  const editorConn = connect(file.slug, stranger.accessToken, editLink.token);
  await waitFor(
    () => ownerConn2.provider.synced && editorConn.provider.synced,
    15_000,
    "owner and editor synced",
  );

  const editorId = `editor-${Date.now()}`;
  editorConn.doc.transact(() => {
    const m = new Y.Map<unknown>();
    m.set("type", "sticky");
    editorConn.doc.getMap<Y.Map<unknown>>("objects").set(editorId, m);
  });
  await waitFor(
    () => ownerConn2.doc.getMap("objects").has(editorId),
    10_000,
    "owner receives edit-link write",
  );
  console.log("✓ edit link can write");

  ownerConn2.provider.destroy();
  editorConn.provider.destroy();

  // --- 4. revocation ------------------------------------------------------
  await call(`/files/share-links/${editLink.id}`, {
    method: "DELETE",
    token: owner.accessToken,
  });
  // The permission cache is short-lived; wait it out so this tests revocation
  // rather than cache timing.
  await sleep(31_000);
  const revoked = connect(file.slug, stranger.accessToken, editLink.token);
  await sleep(2500);
  if (!revoked.isDenied()) {
    throw new Error("SECURITY: a revoked link still connected");
  }
  revoked.provider.destroy();
  console.log("✓ revoked link can no longer connect");

  console.log("\nALL PERMISSION CHECKS PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("PERMISSION DRILL FAILED:", err.message);
  process.exit(1);
});
