# System

How the pieces of CanvasTogether actually talk to each other at runtime, what each
infra dependency is used for, what happens when a dependency goes away, and the
config surface. For the shape of the system (services, data model, deployment), see
[ARCHITECTURE.md](../ARCHITECTURE.md). For domain logic, see [LOGIC.md](LOGIC.md).

## Service-to-service communication

| From | To | Protocol | Sync/async | Notes |
|---|---|---|---|---|
| `apps/web` | `apps/api` | HTTPS/REST (JSON) | Sync (request/response) | Bearer JWT on every call except `/auth/guest`, `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, and `/health*` (see `@Public()` decorator) |
| `apps/web` | `apps/sync` | WebSocket, Hocuspocus binary protocol (Yjs sync protocol over `y-protocols`) | Sync connect, then async bidirectional streaming | Auth token passed once at handshake (`onAuthenticate`), not per-message |
| `apps/web` | S3/R2/MinIO | HTTPS, presigned PUT | Sync (direct browser → bucket, bypasses both `api` and `sync`) | The API only ever signs the URL and later `HEAD`s the object; it never proxies the bytes |
| `apps/api`, `apps/worker` | Postgres | Prisma (`pg` wire protocol) | Sync | Single shared `PrismaClient` per process (`packages/db`) |
| `apps/sync` | Postgres | Prisma | Sync (snapshot fetch/store) + buffered async (update-log writes) | See [Update-log write path](#update-log-write-path) below |
| `apps/api` | Redis | `ioredis` | Sync | Rate-limit counters (Lua script) + room-creation idempotency keys |
| `apps/worker` | Redis | BullMQ (`ioredis` under the hood) | Async (job queue) | Two repeating jobs: `compact-snapshots` (5 min), `gc-assets` (hourly) |
| `apps/worker`, `apps/api` | S3/R2/MinIO | AWS SDK v3 (`@aws-sdk/client-s3`) | Sync, wrapped in timeout+retry+circuit-breaker (`cockatiel`, in `packages/storage`) | Worker only deletes/heads objects (GC); API only presigns/heads |
| all Node services | Sentry | HTTPS (Sentry SDK) | Async, fire-and-forget | Optional — only active when `SENTRY_DSN` is set |

There is no service mesh, message bus, or internal RPC between `apps/api`,
`apps/sync` and `apps/worker` — they only share state through Postgres and, for
rate-limiting/idempotency, Redis. This is deliberate: none of the three needs to call
another synchronously for any request in the system today.

## Infra dependencies

### Postgres

The single source of truth for everything durable: users, projects, rooms, share
links, refresh tokens, the append-only `UpdateLog`, `DocSnapshot`, `CompactionState`,
and `Asset` rows. Both `apps/api` and `apps/sync` read/write it directly via Prisma;
`apps/worker` reads/writes it for compaction and asset GC.

**If Postgres goes down:**
- `apps/api`'s `/health/ready` returns 503 immediately (`dbUp()` check), so an
  orchestrator can pull it out of rotation. `/health/live` stays 200 — the process
  itself is fine.
- `apps/sync` keeps collaborating: live Y.Docs are held in memory, so editing
  continues uninterrupted. New rooms can't be *cold-loaded* (the snapshot fetch fails),
  but already-open rooms are unaffected. `UpdateLogWriter` buffers incoming updates in
  memory (bounded queue, default 10,000 entries) and retries indefinitely for
  transient errors — persistence pauses, but no edits are lost as long as the buffer
  doesn't fill. `/health/ready` on sync also goes 503; `/health` reports `pendingLogWrites`
  so an operator can see the buffer draining once Postgres returns.
- `apps/worker`'s jobs simply fail and retry (BullMQ's built-in exponential backoff,
  3 attempts) — nothing catastrophic, just delayed compaction/GC.
- Verified by `apps/web/scripts/outage-drill.ts`, which stops the Postgres container
  mid-session and asserts collaboration continues, `/health/ready` flips to 503 and
  back, and updates written during the outage land afterwards in the correct order.

### Redis

Two independent uses, both designed to **fail open**:
- Rate limiting (`apps/api`'s `RedisThrottlerStorage`): an atomic Lua script per
  request. If Redis is unreachable, the limiter allows the request through and logs a
  warning once (not per-request, to avoid log spam) — losing abuse protection is
  preferred to the product going down.
- Room-creation idempotency (`RoomsController`, keyed on the client's
  `Idempotency-Key` header): if Redis is unavailable, room creation still succeeds but
  without dedup — a retried request can create a duplicate room. This is logged as a
  warning; it's an explicit, visible gap rather than a silent one.
- `apps/worker` uses Redis as BullMQ's queue backend — this dependency is **not**
  optional. If Redis is down, scheduled compaction/GC jobs simply don't run until it
  recovers; nothing crashes, but maintenance falls behind.

### Object storage (S3-compatible: Cloudflare R2 in production, MinIO locally)

Holds uploaded images and audio recordings. All access goes through `packages/storage`'s
`ObjectStore`, wrapped in a shared timeout(3s)/retry(3 attempts, exponential
backoff)/circuit-breaker(opens after 5 consecutive failures) policy via `cockatiel`.

**If storage is unavailable:** presigning still succeeds (it's local cryptographic
signing, no network call), but the actual upload PUT and any later `HEAD`/`DELETE`
fail. `apps/api`'s aggregate `/health` endpoint reports `storage: false`;
`/health/ready` does **not** depend on storage, so the API stays in rotation (uploads
degrade; everything else keeps working). `apps/worker`'s asset-GC job logs and retries
per-row on the next scheduled run rather than crashing the whole batch.

### Sentry (optional)

Error/exception reporting only — `tracesSampleRate: 0`, so no performance tracing.
Each Node service (`api`, `sync`, `worker`) has its own `instrument.ts`, imported
*before* any other module in `main.ts`/`index.ts`. This ordering matters: TypeScript
compiles `import` to hoisted `require`, so if `Sentry.init()` ran after Express/pg/
ioredis were already required, the SDK's auto-instrumentation would hook nothing and
silently report zero errors while looking correctly wired. `instrument.ts`
deliberately avoids importing `./env` (which would drag in the rest of the app) so the
ordering guarantee holds.

If `SENTRY_DSN` is unset or empty, `Sentry.init` is simply never called — every
service runs fully functional with no Sentry dependency at all.

## Failure-mode summary

| Dependency down | User-visible effect | Verified by |
|---|---|---|
| Postgres | Live editing unaffected; new rooms can't cold-load; REST calls needing DB fail; `/health/ready` → 503 | `outage-drill.ts` |
| Redis (rate limiter) | No effect — requests allowed, logged warning | Code path only (`RedisThrottlerStorage.increment` catch branch) |
| Redis (idempotency) | Duplicate room possible on retry during outage; logged warning | Code path only (`RoomsController.create`, `claim` returning `unavailable`) |
| Redis (BullMQ) | Compaction/asset-GC jobs stop running until Redis returns | Not separately drilled; BullMQ's own retry/backoff applies |
| Object storage | Uploads fail; canvas editing, sync, and auth unaffected; `/health` reports `storage: false` | Code path only (`StorageService.healthy()`) |
| Sentry | No user-visible effect — errors simply aren't reported | n/a (optional dependency) |
| `apps/sync` process restart | In-flight edits since the last debounced snapshot write are replayed from `UpdateLog` on the next cold load; connected clients briefly disconnect and reconnect | `recovery-test.ts` |

## Config and environment variables

Every Node service validates its environment with a Zod schema at import time and
exits with a readable error listing every problem (not just the first) if validation
fails — see each `env.ts`. Nothing here is read lazily; a misconfigured deploy fails
at boot, not on first request.

### `apps/api` ([env.ts](../apps/api/src/env.ts))

| Var | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `REDIS_URL` | yes | Rate limiter + idempotency store |
| `JWT_ACCESS_SECRET` | yes | Signs 1h access tokens (HS256) |
| `JWT_REFRESH_SECRET` | yes | Signs 30d refresh tokens; **must differ** from the access secret (enforced by a Zod `.refine`) — sharing one secret would let a refresh token pass as a valid access token |
| `S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` | yes | Object storage config |
| `S3_REGION` | no (default `auto`) | Passed to the S3 client; MinIO/R2 both accept `auto` |
| `API_PORT` | no (default `3001`) | Listen port |
| `CORS_ORIGIN` | yes | Comma-separated allowlist of exact origins (or `*`); validated to look like a real origin so a typo fails at boot instead of manifesting as a confusing browser CORS error later |
| `SENTRY_DSN` | no | Enables Sentry when set to a valid URL |
| `NODE_ENV` | no (default `development`) | Gates log level/format (pino pretty-printing in non-production) |

### `apps/sync` ([env.ts](../apps/sync/src/env.ts))

`DATABASE_URL`, `JWT_ACCESS_SECRET` (must match the API's — it verifies the same
access tokens), `SYNC_PORT` (default `3002`), `SENTRY_DSN`, `NODE_ENV`. Notably
**no `JWT_REFRESH_SECRET`** — sync only ever verifies access tokens, and explicitly
rejects a token carrying a `type` claim (which only refresh tokens have) so a
misconfigured shared secret can't turn a 30-day refresh token into a WebSocket
credential.

### `apps/worker` ([env.ts](../apps/worker/src/env.ts))

`DATABASE_URL`, `REDIS_URL`, `S3_*` (same shape as the API — it needs storage access
to garbage-collect abandoned uploads), `SENTRY_DSN`, `NODE_ENV`.

### `apps/web` (build-time, via Vite)

`VITE_API_URL`, `VITE_SYNC_URL` — baked into the static bundle at build time (passed
as Docker `ARG`s / Vercel env vars), not read at runtime. Changing them requires a
rebuild, not a redeploy of existing assets.

### Root `.env` ([.env.example](../.env.example))

Local dev only. All four Node services load it via `dotenv.config({ path: "../../.env" })`
before their own local `.env`, so one file covers the whole stack in development.
Production sets the same variable names directly as platform env vars (Railway/Vercel)
— there is no separate production config file.

## Local dev vs. production

| Aspect | Local dev | Production |
|---|---|---|
| Process model | Four plain Node processes via `pnpm dev` (or fully containerized via `docker compose --profile full up --build`) | Four separate containers, one per Railway service |
| Postgres/Redis/MinIO | `docker compose up -d`, non-default host ports (`5433`, `6380`, `9000`) to avoid clashing with local installs | Railway-attached Postgres/Redis; Cloudflare R2 for storage |
| CORS | `http://localhost:5173,http://localhost:4173` | The deployed web origin(s), set via `CORS_ORIGIN` |
| JWT secrets | Placeholder values in `.env.example` (`dev-access-secret-change-me`) | Must be real secrets, set via Railway env vars |
| Prisma client generation | Runs as part of `pnpm build`; **must stop `api`/`sync`/`worker` first on Windows** — `prisma generate` EPERMs on the query-engine DLL while those processes hold it open | Generated inside each Dockerfile's runtime stage, matching that stage's own `openssl` (engine binaries are libssl-version-sensitive) |
| Static web serving | Vite dev server (`pnpm dev`, port 5173) or `vite preview` (port 4173) | Either Vercel's static hosting, or the `apps/web/Dockerfile`'s nginx stage (`nginx.conf` sets 1-year immutable caching on hashed assets, `no-cache` on `index.html` so a stale index never points at a deleted bundle) |
| Sentry | Typically unset (`SENTRY_DSN=`) | Set per-service if error tracking is wanted |
| Migrations | `pnpm db:migrate` (`prisma migrate dev`, interactive-friendly) | `prisma migrate deploy`, run as part of each container's boot (`api`'s `CMD` runs it before starting the process; not repeated for `sync`/`worker`, which assume the API's rollout already migrated) |

## Local dev setup

```bash
cp .env.example .env
docker compose up -d          # postgres :5433, redis :6380, minio :9000/:9001
pnpm install
pnpm db:migrate
pnpm seed:demo                 # optional: seeds /f/demo and /f/perf-150
pnpm dev                       # builds packages/*, then runs all four apps in parallel
```

`pnpm dev` first builds `packages/*` (so `apps/*` resolve real `dist` output for
non-web consumers), then runs every `apps/*` package's own `dev` script in parallel
(`nest start --watch` for the API, `tsx watch` for sync/worker, `vite` for web).

### Verification scripts (`apps/web/scripts/`)

These assert behavior against a *running* stack rather than mocks — they catch bugs
unit tests structurally cannot (cross-client behavior, real WebSocket auth, real
browser rendering):

| Script | Proves |
|---|---|
| `sync-test.ts` | Two clients converge via Hocuspocus; the API's history endpoint has the logged update with a correct actor |
| `recovery-test.ts` | Bad JWT is rejected; state survives a sync-server restart via the Postgres snapshot |
| `permissions-drill.ts` | A view-link client's writes are dropped server-side; an edit-link client can write; a linkless stranger can't connect; a revoked link locks out reconnects |
| `outage-drill.ts` | Collaboration survives a Postgres outage; `/health/ready` reflects it; buffered updates land in order afterward |
| `collab-drill.ts` | Two real browsers — mid-gesture resize is visible to a peer *during* the drag, not just on release |
| `replay-recording-check.ts` | The WebM export of a replay is a real, non-empty video file |
| `shots.ts`, `workspace-shots.ts` | Visual regression via screenshots of public pages and in-canvas surfaces |
