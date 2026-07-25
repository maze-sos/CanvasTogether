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
  `Y.Map` of properties with nested `Y.Text` for text/sticky content.
- **Awareness (ephemeral, never persisted)**: cursors, viewports, in-flight physics
  deltas. This is why the update log stays small — 60fps physics never touches the CRDT.
- **Physics ownership**: last client to grab an object simulates it; others render its
  awareness deltas. On Matter.js sleep the owner writes the resting position to Yjs once.
  If an owner disconnects mid-flight, the lowest remaining clientID adopts the object.
- **UpdateLog**: append-only, written by a `document.on("update")` hook in the sync
  server with the authenticated user as actor. Serves three roles: time-travel replay,
  audit log, and disaster recovery. The worker's compaction merges it into DocSnapshot
  for fast cold loads but **never deletes rows**.

## Authentication

Guest username → 1h access JWT + 30d rotating refresh JWT. REST uses a global guard
(the verified token is the only identity source). The Hocuspocus provider fetches a
fresh access token on every (re)connect, so long sessions and offline→online
transitions never fail on expiry. Room access = possession of the unguessable slug.

## Failure modes ("if X is down, Y happens")

| Dependency   | Effect when down                      | Behavior                                                                                                                                                                                              |
| ------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Postgres     | Persistence pauses                    | **Live rooms keep collaborating** — Yjs state lives in the sync process's memory; snapshot/log writes fail soft (logged, retried by nature of debounced store). New room loads fail until it returns. |
| Redis        | No queue/idempotency/rate-limit store | API keeps serving — the Redis-backed throttler **fails open** (logged), idempotency degrades to none; worker jobs pause and resume. The canvas is unaffected.                                         |
| S3/R2        | Uploads fail                          | Upload retries ×3 with backoff, then a toast with the error; canvas editing unaffected. Existing images may still render from browser cache.                                                          |
| sync process | Real-time pauses                      | Clients show "Offline — saved locally", keep editing via y-indexeddb, and auto-reconnect + resync the diff. On restart the server reloads state from DocSnapshot (verified by `recovery-test.ts`).    |
| api process  | No new rooms/logins/uploads           | Existing canvas sessions continue (WS is separate); token refresh fails → sessions survive until access-token expiry.                                                                                 |

## Resilience & security measures

- Graceful shutdown: SIGTERM → `hocuspocus.destroy()` flushes every open doc to
  Postgres before exit (redeploys lose nothing).
- `cockatiel` timeout + retry + circuit breaker around storage calls (`StorageService`
  is the only file that touches the S3 SDK).
- zod-validated env at boot (fail fast), `helmet`, strict CORS allowlist,
  class-validator DTOs with whitelist+forbid, MIME/size checks **before** presigning
  (and the presigned PUT signs `Content-Length`, so the claimed size is enforced),
  per-room connection caps plus a server-side object-cap backstop in the sync
  process, Redis-backed rate limiting (atomic Lua, shared across instances,
  fails open) with auth endpoints throttled hardest (10/min), JWT verification
  pinned to HS256, structured logs via nestjs-pino, lockfile + pinned
  yjs/hocuspocus + Dependabot.
- UpdateLog writes are buffered on database failure and drained FIFO (original
  timestamps kept, order preserved) — a Postgres blip cannot silently punch a
  hole in the time-travel/audit history.
- Worker compaction can transiently overwrite a fresher `DocSnapshot` with a
  slightly-stale one when it races a live room's own debounced store; harmless
  and self-healing, since `UpdateLog` — the time-travel/audit source of
  truth — is never touched by either writer.
- Refresh tokens are reissued on `/auth/refresh` but **not revoked** — there
  is no server-side blacklist, so a previously-issued, unexpired refresh token
  stays independently valid for its full 30-day life. Acceptable for
  guest-tier auth; true revocation belongs to the httpOnly-cookie hardening
  step documented below for real accounts.
- Health: `/health` on api (db/redis/storage component booleans) and sync (db).

## Dependency exit plans

- **Cloudflare R2 ↔ AWS S3 ↔ MinIO**: same S3 API behind `StorageService`; switching is
  an env change (`S3_ENDPOINT`, keys). Local dev already proves it by running MinIO.
- **Railway → Fly/Render**: services are plain Dockerfiles with env-var config; nothing
  Railway-specific in code.
- **Hocuspocus**: thin layer (auth hook + database extension + one update listener, ~150
  lines). Could be replaced by y-websocket or a custom ws server against the same Yjs
  documents without touching client object logic.
- **Yjs**: the object model is plain maps/text; Loro (Rust CRDT, similar API) is the
  documented fallback if the ecosystem ever stalls.
- **Auth → real accounts**: guard and AuthService stay; only the issue flow changes
  (add email/OAuth), tokens and WS auth are unchanged. Hardening step: move refresh
  token to an httpOnly cookie.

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
