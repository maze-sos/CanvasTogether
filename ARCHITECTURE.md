# Architecture

CanvasTogether is a real-time collaborative infinite canvas: create a room, share a
link, and edit shapes, text, sticky notes, images and voice notes together, with
live cursors, a physics engine, offline support, and full session replay.

This document describes the system from the outside in. For runtime communication
details and failure modes, see [docs/SYSTEM.md](docs/SYSTEM.md). For domain logic and
algorithms, see [docs/LOGIC.md](docs/LOGIC.md). For the product surface, see
[docs/FEATURES.md](docs/FEATURES.md).

## Why four services instead of one

The canvas has two fundamentally different kinds of state, and splitting them into
different processes is the main shape of this system:

- **Document state** (shapes, text, images) must be strongly consistent, conflict-free
  under concurrent edits, and durable. This is a CRDT (Yjs) problem, and it lives in
  **`apps/sync`**, a long-lived WebSocket process holding documents in memory.
- **Account/authorization state** (who can see or edit what) is relational, needs
  transactions, and is queried far less often than the document is edited. This lives
  in **`apps/api`**, a stateless REST service that can scale horizontally.

Two more processes exist because neither of the above should own them:

- **`apps/worker`** does periodic maintenance (folding the append-only edit log into a
  snapshot, garbage-collecting abandoned uploads) that doesn't belong on the request
  path of either the API or the sync server.
- **`apps/web`** is the browser client — a Vite/React SPA that talks to both `api`
  (REST) and `sync` (WebSocket) directly; it has no server-side rendering step.

## Monorepo layout

pnpm workspaces, `apps/*` and `packages/*` (see [pnpm-workspace.yaml](pnpm-workspace.yaml)).

| Package | Responsibility | Does *not* own |
|---|---|---|
| [apps/web](apps/web) | React SPA: canvas rendering (react-konva), Yjs client, client-side physics (Matter.js), offline persistence (y-indexeddb), export, replay | Any authority — it defers to the API/sync server for everything it can't do locally (auth, access control, persistence) |
| [apps/api](apps/api) | REST: auth (guest + email/password), refresh-token rotation, projects, files/rooms, share links, presigned uploads, history pagination, health | The live document; it never touches a Y.Doc directly, only `UpdateLog`/`DocSnapshot` rows |
| [apps/sync](apps/sync) | Hocuspocus WebSocket server: holds live Y.Docs in memory, authenticates connections, enforces read-only for viewers, persists snapshots + an append-only update log | Account management, REST concerns, uploads |
| [apps/worker](apps/worker) | BullMQ jobs: incremental snapshot compaction (every 5 min), pending-asset GC (hourly) | Anything on a live request path — it only ever touches Postgres/S3 asynchronously |
| [packages/db](packages/db) | Prisma schema + a single shared `PrismaClient` instance, re-exported | Business logic — it's just the schema and the client |
| [packages/shared](packages/shared) | Zod schemas, shared TypeScript types (`BaseObject`, `AwarenessState`, auth/project/room DTOs), limits, and a couple of pure helpers (`textDiff`, `roleAtLeast`) used by both client and servers | Anything with a runtime dependency on Node or the DOM — it must build for both |
| [packages/storage](packages/storage) | The only place the S3 SDK is touched: presigned PUTs, existence checks, deletes, wrapped in timeout/retry/circuit-breaker | Any notion of "asset" as a domain concept (that's `apps/api`'s `Asset` model) |

`packages/shared` is built as CommonJS (consumed directly by the Nest/Node apps), but
`apps/web` imports its TypeScript source via a Vite alias instead of the built dist —
Rollup's CJS named-export detection doesn't handle it correctly. See
[apps/web/vite.config.ts](apps/web/vite.config.ts).

## Data flow: three core operations end to end

### 1. Opening and editing a canvas

1. Browser calls `GET /rooms/:slug` (apps/api) to resolve access (`AccessService`) and
   get the room's display name/project — this is the *only* REST involvement in
   editing.
2. `apps/web` opens a Yjs document (`connectRoom`, [apps/web/src/yjs/room.ts](apps/web/src/yjs/room.ts)):
   - `IndexeddbPersistence` loads any local copy instantly (offline-first).
   - A `HocuspocusProvider` WebSocket connects to `apps/sync`, sending a JWT (and
     optionally a share token) as the handshake payload.
3. `apps/sync`'s `onAuthenticate` verifies the JWT, resolves access via
   `resolveAccess` (a cached mirror of the API's `AccessService` — see
   [docs/LOGIC.md](docs/LOGIC.md#access-control-a-single-set-of-rules-checked-twice)),
   and marks the connection `readOnly` for viewers.
4. On first load for a room, the `@hocuspocus/extension-database` fetch hook replays
   `DocSnapshot` + any newer `UpdateLog` rows into a fresh `Y.Doc` and hands it to
   Hocuspocus.
5. Every local edit (`createObject`/`updateObject`/etc. in
   [apps/web/src/yjs/objects.ts](apps/web/src/yjs/objects.ts)) is a Yjs transaction;
   Hocuspocus broadcasts the resulting binary update to every other connection on that
   document and appends it to `UpdateLogWriter`'s queue for durable, ordered persistence.
   IndexedDB persists it locally too, so a refresh (or going offline) doesn't lose it.
6. Ephemeral state — cursors, viewports, in-flight resize/rotate, physics deltas,
   peer selection — never goes through Yjs. It rides Yjs **awareness**, a
   separate gossip channel that isn't logged or persisted.

### 2. Auth and session refresh

1. `POST /auth/guest` or `/auth/register` or `/auth/login` returns a 1-hour access JWT
   and a 30-day refresh JWT (`apps/api/src/auth/auth.service.ts`). The refresh token's
   `jti` is stored as a `RefreshToken` row (hash only).
2. The web client stores both in `localStorage` ([apps/web/src/lib/session.ts](apps/web/src/lib/session.ts))
   and refreshes proactively — any call to `getFreshAccessToken()` rotates the token if
   it's within 60s of expiry, single-flighted so concurrent callers share one refresh.
3. Refresh is **rotating with reuse detection**: spending a refresh token revokes it
   and records its successor. Presenting an already-spent token means it leaked, so
   the whole family (every token that descends from the same login) is revoked.
4. A guest who registers is upgraded in place (same user row gains an email/password),
   so rooms and uploads they already created survive the transition.

### 3. Uploading an image or voice note

1. Client calls `POST /uploads/presign` with room slug, MIME, and size.
   `apps/api` validates MIME/size against `packages/shared`'s limits, checks the
   caller has editor access to that room, and — **before** handing out a URL —
   creates a `pending` `Asset` row (so a client crash after presigning still leaves a
   row the worker can reconcile).
2. `packages/storage` signs a PUT whose `Content-Length` is part of the signature: the
   client can't upload a different size than it declared.
3. The browser PUTs the blob directly to S3/R2/MinIO (never through the API), then
   calls `POST /uploads/complete`, which `HEAD`s the object in the bucket and flips the
   row to `ready` with the real size. A missed `complete` call costs nothing — the
   worker's GC job checks the bucket before deleting a stale `pending` row.

## Data model

Full schema: [packages/db/prisma/schema.prisma](packages/db/prisma/schema.prisma).

```
User ──< Room >── Project ──< ProjectMember >── User
  │        │            │
  │        ├──< ShareLink
  │        ├──< Asset
  │        ├──< UpdateLog (append-only)
  │        ├── DocSnapshot (1:1, latest merged state)
  │        └── CompactionState (1:1, worker bookkeeping)
  └──< RefreshToken
```

Design choices worth knowing before reading the schema:

- **`Room` is still called `Room`, not `File`**, even though the product calls it a
  "file": `slug` is the Yjs document name *and* the `/f/:slug` URL, so renaming the
  model would touch every app for no behavioural gain.
- **`Room.projectId` is nullable.** Rooms created before projects existed (or created
  from the landing page without signing into a project) keep working — "legacy
  canvases," reachable by anyone who has the slug, editable by their creator from the
  dashboard. This is a deliberate non-breaking migration path, not an oversight.
- **`ProjectMember` includes an `owner` row for the project's owner**, not just
  `editor`/`viewer`. That makes every permission check a single membership lookup with
  no special-cased owner branch.
- **`ShareLink` carries its own permission** (`view` | `edit`), independent of project
  membership, and can be revoked without touching the project. It's how a non-member
  gets in.
- **`UpdateLog` is append-only and never deleted.** It's simultaneously the time-travel
  replay source and the audit log. `DocSnapshot` is a compaction of it (for fast cold
  loads); `CompactionState` tracks how far the worker has folded the log in, so
  compaction is incremental rather than replaying full history every run.
- **`RefreshToken` is a row per token**, not a bare JWT trusted on its face — that's
  what makes revocation and reuse-detection possible at all.

## Deployment topology

| Piece | Runs | How it gets there |
|---|---|---|
| `apps/api`, `apps/sync`, `apps/worker` | Railway, one service each, each built from its own multi-stage `Dockerfile` | `.github/workflows/ci.yml` runs `railway up --service <name>` per service on push to `main`, gated on a `RAILWAY_TOKEN` secret existing |
| `apps/web` | Vercel (static Vite build) | Same workflow runs `vercel deploy --prod`, gated on `VERCEL_TOKEN`; `VITE_API_URL`/`VITE_SYNC_URL` are baked in at build time |
| Postgres, Redis | Railway-attached instances in production; `docker compose up -d` locally (ports 5433/6380 to avoid clashing with a host install) | n/a |
| Object storage | Cloudflare R2 in production (S3-compatible); MinIO locally, same API surface behind `packages/storage`'s `ObjectStore` | Swapping providers is an env var change, not a code change |
| Sentry | Optional; enabled per-service by setting `SENTRY_DSN` | `instrument.ts` in each Node service is imported before anything else so Sentry's auto-instrumentation actually wraps the modules it needs to |

Local dev instead runs everything as plain Node processes (`pnpm dev`) against the
same Dockerized Postgres/Redis/MinIO; `docker compose --profile full up --build` will
also containerize all four apps if you want to test the built images. See
[docs/SYSTEM.md](docs/SYSTEM.md#local-dev-vs-production) for exactly where the two
diverge.

**Unverified:** no Railway/Vercel deployment has actually been run from this repo as
of this writing — the CI deploy job exists and is gated on secrets, but its correctness
in a real Railway/Vercel account hasn't been exercised end-to-end.

## Key architectural decisions

These are decisions verified from the code and their rationale as stated in the code's
own comments — not assumed after the fact.

- **CRDT sync via Yjs + Hocuspocus, not a custom OT system.** Buys conflict-free
  concurrent editing and offline merge for free. Cost: canvas objects live in a flat
  `Y.Map<Y.Map<unknown>>`, so anything that looks like a parent/child relationship
  (groups, sections) has to be modeled as a scalar reference (`groupId`, `sectionId`)
  rather than actual nesting — see [docs/LOGIC.md](docs/LOGIC.md) for why that's a
  feature, not a workaround, under concurrent edits.
- **Ephemeral state rides Yjs awareness, not the document.** Cursors, viewports,
  in-flight resize/rotate geometry, and physics deltas would otherwise mean writing to
  the CRDT (and therefore the append-only log) at 30-60Hz. Awareness is gossip that
  is never logged or persisted, so a resize gesture streams live to peers without
  bloating history.
- **One authorization service, checked twice.** `AccessService` (apps/api) and
  `resolveAccess` (apps/sync/src/permissions.ts) implement identical rules
  independently, specifically so the WebSocket can't end up more permissive than the
  REST API. Viewers get `connection.readOnly = true` set server-side in sync — the
  disabled UI controls are a courtesy, not the enforcement.
- **The Redis-backed rate limiter fails open.** If Redis is unreachable, requests are
  allowed through with a logged warning rather than the product going down — losing
  abuse protection is judged a smaller failure than losing service.
- **The append-only update-log writer is one queue, one drain loop, no direct-write
  fast path.** An earlier version wrote straight to Postgres when the queue was empty
  and only buffered on failure — which could invert replay order whenever one write
  failed while a later one succeeded. Order matters here because replay applies rows
  by ascending id.
- **Storage is abstracted behind one package (`packages/storage`) used identically by
  api and worker.** Local dev points it at MinIO; production points it at Cloudflare
  R2. Both speak the S3 API, so switching is a config change, not a code change — the
  actual exit plan for that vendor dependency.
- **JWT auth with locally-verified HS256 tokens**, not a hosted auth provider — no
  vendor dependency to exit from for identity. The trade-off is CanvasTogether owns
  password hashing, rotation and reuse-detection itself (see
  `apps/api/src/auth/auth.service.ts`).

## Known limitations / where this would need to change to scale further

- **One Y.Doc per room lives entirely in one `apps/sync` process's memory.** There is
  no sharding or handoff between sync instances — running more than one sync replica
  would need sticky routing per room (or a different architecture, like a Redis-backed
  Yjs relay) that does not exist today.
- **`MAX_CONNECTIONS_PER_ROOM` (25) and `MAX_OBJECTS_PER_ROOM` (1000)** are hard caps
  enforced both client-side (soft, for good citizens) and server-side (`beforeHandleMessage`
  in apps/sync, a backstop against a bypassed client). They exist because an unbounded
  room threatens both the in-memory Y.Doc and the O(n) work several client-side
  operations do (see docs/LOGIC.md). Raising them is possible but changes the
  performance envelope the client code was tuned against.
- **The permission cache in `apps/sync` (30s TTL)** means a revoked share link or
  changed role can take up to 30 seconds plus a reconnect to actually lock someone
  out of a live session, even though a fresh REST call sees the change immediately.
- **No horizontal scaling story for the worker's compaction job** — it iterates every
  room in the database every 5 minutes single-threaded. Fine at hackathon/early-product
  scale; would need partitioning (e.g., by room id hash) if the room count grew by
  orders of magnitude.
- **Comments have no server-side cap enforcement** (unlike canvas objects) — only a
  client-side soft limit (`MAX_COMMENTS_PER_ROOM`). A bypassed client could grow a
  room's comment map unbounded.

## Dependency exit plans

| Dependency | Coupling | Exit path |
|---|---|---|
| Cloudflare R2 | Config only (`S3_*` env vars) behind `packages/storage`'s `ObjectStore` | Point at any S3-compatible provider (already proven against MinIO locally) |
| Railway | Docker images built from standard multi-stage Dockerfiles | Any container host that can build a Dockerfile and inject env vars |
| Vercel | Static build output (`apps/web/dist`) plus an `nginx.conf` already exists for containerized serving | Any static host, or the existing `docker compose --profile full` nginx container |
| Sentry | Entirely optional — every service runs fully functional with `SENTRY_DSN` unset | Remove `@sentry/*` imports and the `instrument.ts` files; nothing else depends on Sentry being present |
| Hocuspocus/Yjs | Central to the sync architecture — this is the one genuinely hard dependency | No practical exit without redesigning the collaboration model; this is a deliberate, load-bearing choice, not incidental coupling |
