# Architecture

## Data flow

```
                     ┌────────────┐  REST (JWT)   ┌──────────────┐
                     │            │──────────────▶│  api (Nest)  │──▶ Postgres (rooms,
                     │  web (SPA) │               │  :3001       │      users, assets)
                     │  Konva +   │  presigned PUT└──────┬───────┘
                     │  Yjs +     │──────────────▶ S3 API │ Redis (BullMQ,
                     │  Matter.js │               (R2/MinIO) idempotency)
                     │            │
                     │ y-indexeddb│  WebSocket (JWT)  ┌──────────────┐
                     │ (offline)  │◀─────────────────▶│ sync         │──▶ Postgres
                     └────────────┘   Yjs updates +   │ (Hocuspocus) │    (DocSnapshot,
                                      awareness       │ :3002        │     UpdateLog)
                                                      └──────────────┘
                                       worker (BullMQ) ──▶ merges UpdateLog → DocSnapshot
```

- **Document model**: one Y.Doc per room; `Y.Map("objects")` keyed by object id, each a
  `Y.Map` of properties with nested `Y.Text` for text/sticky content. Every field is
  read with a default, so a document written before a field existed still loads.
- **Grouping** is flat: a `group` object with no geometry, plus a `groupId` scalar on
  each member. Nesting children inside a container would make two people grouping
  overlapping selections fight over a shared array; a per-member last-write-wins field
  cannot corrupt. A group's bounds are derived from its members at render time.
- **Awareness (ephemeral, never persisted)**: cursors, viewports, selections, in-flight
  physics deltas and in-flight resize/rotate geometry. This is why the update log stays
  small — 60fps physics and continuous gestures never touch the CRDT.
- **Live gestures**: dragging writes to the document per frame (rAF-coalesced), but
  resize/rotate streams over awareness and commits once on release. Not a stylistic
  split: the transformed node is a Konva `Group` whose size lives on its children while
  the handles drive the Group's `scale`, so folding one into the other every frame makes
  the two chase each other. `apps/web/scripts/collab-drill.ts` asserts a second browser
  observes the intermediate sizes.
- **Physics ownership**: last client to grab an object simulates it; others render its
  awareness deltas. On Matter.js sleep the owner writes the resting position to Yjs once.
  If an owner disconnects mid-flight, the lowest remaining clientID adopts the object.
- **UpdateLog**: append-only, written by a `document.on("update")` hook in the sync
  server with the authenticated user as actor. Serves three roles: time-travel replay,
  audit log, and disaster recovery. The worker's compaction merges it into DocSnapshot
  for fast cold loads but **never deletes rows**.
- **Write ordering**: every log entry goes through one in-memory queue drained by a
  single loop (`apps/sync/src/log-writer.ts`). There is no direct-write fast path, because
  a write that fails while a later one succeeds would otherwise land with a higher
  autoincrement id and invert replay order. A row that can never be inserted (permanent
  Prisma error) is retried a bounded number of times, then reported to Sentry and dropped,
  so one bad row cannot block the entries behind it.
- **Compaction is incremental**: `CompactionState.lastAppliedLogId` is a per-room
  high-water mark, so each run folds in only what is new. The snapshot write is
  conditional on `updatedAt` being unchanged since it was read — if the sync process
  persisted newer state meanwhile, compaction discards its merge rather than overwriting
  (sync's snapshot is the full live document, so it is always the safer of the two).

## Authentication

Two ways in, one identity model:

- **Guest**: pick a name → 1h access JWT + 30d refresh JWT. No email, no password.
- **Account**: email + password (bcryptjs). Registering while holding a guest token
  **upgrades that row in place**, so rooms, uploads and update-log attribution made as
  a guest survive; a second account would strand all of it.

REST uses a global guard — the verified token is the only identity source. The
Hocuspocus provider fetches a fresh access token on every (re)connect, so long
sessions and offline→online transitions never fail on expiry.

Refresh tokens are one row per issue (`RefreshToken`, storing a hash and a `jti`).
Spending one revokes it and records its successor, so presenting an already-spent
token means a copy leaked: the whole family is revoked and both holders must sign in
again. Logout and password changes revoke server-side, not just in the browser.

## Authorization

`AccessService` (api) and `permissions.ts` (sync) implement the same three rules, so
the WebSocket cannot end up more permissive than the REST API:

1. **Project membership** — `owner ⊃ editor ⊃ viewer`, resolved from `ProjectMember`.
2. **Share link** — an unrevoked `ShareLink` token grants exactly its own permission
   (`view` or `edit`) on exactly its own file. Revoking is immediate.
3. **Legacy** — a room with no `projectId` predates projects; any signed-in user with
   the slug may edit it, exactly as before, so old links keep working.

A slug is no longer a capability on its own. Viewers get
`connection.readOnly = true` in `onAuthenticate`, so hocuspocus drops their sync
updates server-side — the hidden edit controls in the UI are a courtesy, not the
enforcement. `apps/web/scripts/permissions-drill.ts` proves this against the running
stack: it connects a view-link client, writes from it, and asserts nothing reaches the
other clients.

Projects contain files (`Room` rows — the model keeps its original name because `slug`
is the Yjs document name, the URL and the upload target; the UI calls them files).

## Failure modes ("if X is down, Y happens")

Verified, not asserted: `apps/web/scripts/outage-drill.ts` stops the Postgres container
against the running stack and checks each claim below — collaboration continues, readiness
flips to 503 while liveness stays 200, and the entries buffered during the outage are
persisted afterwards in order.

| Dependency   | Effect when down                      | Behavior                                                                                                                                                                                                   |
| ------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Postgres     | Persistence pauses                    | **Live rooms keep collaborating** — Yjs state lives in the sync process's memory; snapshot writes fail soft (logged) and log writes queue in order until it returns. New room loads fail until it returns. |
| Redis        | No queue/idempotency/rate-limit store | API keeps serving — the Redis-backed throttler **fails open** (logged), idempotency degrades to none; worker jobs pause and resume. The canvas is unaffected.                                              |
| S3/R2        | Uploads fail                          | Upload retries ×3 with backoff, then a toast with the error; canvas editing unaffected. Existing images may still render from browser cache.                                                               |
| sync process | Real-time pauses                      | Clients show "Offline — saved locally", keep editing via y-indexeddb, and auto-reconnect + resync the diff. On restart the server reloads state from DocSnapshot (verified by `recovery-test.ts`).         |
| api process  | No new rooms/logins/uploads           | Existing canvas sessions continue (WS is separate); token refresh fails → sessions survive until access-token expiry.                                                                                      |

## Resilience & security measures

- Graceful shutdown: SIGTERM → `hocuspocus.destroy()` flushes every open doc to
  Postgres before exit (redeploys lose nothing).
- `cockatiel` timeout + retry + circuit breaker around storage calls (`@rcic/storage`
  is the only package that touches the S3 SDK; the API wraps it as a Nest provider and
  the worker uses it directly for asset GC).
- zod-validated env at boot (fail fast), `helmet`, strict CORS allowlist,
  class-validator DTOs with whitelist+forbid, MIME/size checks **before** presigning
  (and the presigned PUT signs `Content-Length`, so the claimed size is enforced),
  per-room connection caps (counting sockets still authenticating, so the cap
  isn't a time-of-check race) plus a server-side object-cap backstop in the sync
  process, Redis-backed rate limiting (atomic Lua, shared across instances,
  fails open) with auth endpoints throttled hardest (10/min) and the heavy reads
  capped below the global default (history 30/min, presign 20/min), JWT
  verification pinned to HS256 and rejecting a refresh token presented as an
  access token, boot-time refusal to start if the two JWT secrets match,
  structured logs via pino in all three services, lockfile + pinned
  yjs/hocuspocus + Dependabot.
- Errors reach Sentry: `instrument.ts` is the first import in every service so the
  SDK initialises before the modules it instruments are required, a global Nest
  exception filter captures 5xx (503 from readiness excluded — that's a signal, not
  a fault), and both background services capture uncaught exceptions.
- UpdateLog writes are queued and drained by a single loop (original timestamps kept,
  order preserved) — a Postgres blip cannot silently punch a hole in the
  time-travel/audit history, nor reorder it.
- Worker compaction cannot overwrite a fresher `DocSnapshot`: the write is guarded by
  the `updatedAt` value it read, and a lost race means the merge is discarded and the
  high-water mark is not advanced, so the next run retries.
- Assets are recorded as `pending` before their presigned URL is issued and confirmed
  (against the bucket, not the client's word) via `POST /uploads/complete`. The worker
  reaps pending rows older than a day, checking the bucket first so a lost confirmation
  promotes the row instead of deleting a live object.
- Refresh tokens rotate with reuse detection and are revocable server-side (see
  Authentication above). Passwords are bcrypt (cost 11); login compares against a
  dummy hash for unknown emails so response time doesn't disclose which addresses
  are registered.
- Health: `/health/live` (process only), `/health/ready` (503 when Postgres is
  unreachable — Redis and S3 degrade gracefully and do not affect routing), and
  `/health` (component booleans for humans). Both api and sync expose all three.

## Dependency exit plans

- **Cloudflare R2 ↔ AWS S3 ↔ MinIO**: same S3 API behind `@rcic/storage` (the only
  package that touches the SDK; the API and the worker both consume it); switching is
  an env change (`S3_ENDPOINT`, keys). Local dev already proves it by running MinIO.
- **Railway → Fly/Render**: services are plain Dockerfiles with env-var config; nothing
  Railway-specific in code.
- **Hocuspocus**: thin layer (auth hook + database extension + one update listener, ~150
  lines). Could be replaced by y-websocket or a custom ws server against the same Yjs
  documents without touching client object logic.
- **Yjs**: the object model is plain maps/text; Loro (Rust CRDT, similar API) is the
  documented fallback if the ecosystem ever stalls.
- **Email delivery**: nothing sends mail yet, but `EmailService` is a DI seam with a
  logging implementation. Adding OTP or password reset means binding a Resend-backed
  provider in `AuthModule` and writing the endpoints — no changes to existing code.
- **Auth hardening (not done)**: tokens still live in `localStorage`. Moving the
  refresh token to an httpOnly cookie is the next step; it is not free, because the
  WebSocket handshake passes the access token as a string, so that path needs its own
  answer.

## Scaling notes & design decisions

- **API scales horizontally today**: it is stateless and the throttler store is
  Redis (atomic Lua script), so limits hold across instances. The **sync
  process stays single-instance by design** — one instance comfortably serves
  the current scale; running several would require `extension-redis` pub/sub
  and is the documented next step, not a blocker.
- **Physics is owner-authoritative, not lockstep** (a deliberate decision — a
  fully synced authoritative simulation is a game-server project). Remote
  viewers render in-flight objects with dead reckoning: positions extrapolate
  along last-known velocity and ease toward each ~20 Hz sample, so flight looks
  smooth everywhere; every client converges exactly at the committed resting
  position. One nuance: a remote object's _collision body_ tracks the raw
  broadcast delta while its _render_ position is the smoothed one — collision
  truth is favored over cosmetics, so a fast-moving remote object can be drawn
  a few pixels from where it actually collides, resolving the instant it
  settles.
- **SVG export** wraps text using real canvas text metrics (same font as the
  editor), embeds images as data URIs (self-contained, opens offline), and
  renders audio as the same card the canvas shows, hyperlinked to the
  recording — a static SVG cannot embed a player, a link is the honest maximum.
- **The web bundle is code-split**: the landing route ships without the canvas
  stack; Konva, Yjs and Matter.js are separate cached vendor chunks; the replay
  UI loads on demand.
- **Store reads are per-field selectors** (`useStore((s) => s.tool)`), never a
  whole-store destructure. A cursor moving at 30Hz updates peers, and a component
  subscribed to the whole store re-renders on every one of those — which used to
  mean the toolbar, top bar, minimap and style panel redrew continuously while
  anyone moved a mouse.
- **Theme**: the site, auth and dashboard follow a saved preference, else the
  browser's `prefers-color-scheme`; `data-theme` on `<html>` is the single source
  of truth and an inline script sets it before first paint. The canvas pins itself
  dark — on an infinite canvas the artwork should be the brightest thing on screen.

## Verification scripts

These live in `apps/web/scripts/` and run against a live stack (`pnpm dev`). They
cover the claims that unit tests structurally cannot:

| Script                             | Proves                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `outage-drill.ts`                  | Collaboration survives a Postgres outage; readiness reports 503; buffered log entries persist in order. |
| `permissions-drill.ts`             | A view-only client's writes never reach other clients, and a revoked link cannot reconnect.             |
| `collab-drill.ts`                  | Two browsers: live resize is visible mid-gesture, peer selections show, grouping replicates.            |
| `replay-recording-check.ts`        | The replay download is a real WebM (size + EBML magic), not an empty container.                         |
| `sync-test.ts`, `recovery-test.ts` | Two-client convergence, actor-attributed history, snapshot recovery, bad-token rejection.               |
| `shots.ts`, `workspace-shots.ts`   | Screenshot every page in both themes and at mobile width; assert pages actually scroll.                 |
