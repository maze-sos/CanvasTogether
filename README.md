# CanvasTogether

Full documentation set:

- [ARCHITECTURE.md](ARCHITECTURE.md) — system shape, data flow, data model, deployment topology
- [docs/SYSTEM.md](docs/SYSTEM.md) — service communication, infra failure modes, config/env reference
- [docs/LOGIC.md](docs/LOGIC.md) — domain concepts, algorithms, state machines, edge cases
- [docs/FEATURES.md](docs/FEATURES.md) — every feature, verified against behavior, with maturity called out

Per-app/package READMEs: [apps/web](apps/web/README.md) ·
[apps/api](apps/api/README.md) · [apps/sync](apps/sync/README.md) ·
[apps/worker](apps/worker/README.md) · [packages/db](packages/db/README.md) ·
[packages/shared](packages/shared/README.md) · [packages/storage](packages/storage/README.md)

## What this is

CanvasTogether is a real-time collaborative infinite canvas — shapes, text, sticky
notes, images, audio voice notes, threaded comments, live cursors, and a physics
engine, shared by everyone in a room. It was built solo for a judged RCIC 48-hour
hackathon assessment. The core technical bet: canvas state is a Yjs CRDT synced over
Hocuspocus, so concurrent edits never conflict and the app keeps working offline
(`y-indexeddb`) with automatic merge on reconnect — there is no server that owns the
"real" copy of the canvas mid-session. Every accepted change is also appended to a
Postgres update log, which is what makes time-travel replay, post-restart recovery,
and per-actor audit history possible on top of a system that otherwise has no single
source of truth.

## Tech stack

**Frontend** (`apps/web`)

- React 18.3 + TypeScript, built with Vite 5.4
- `react-konva` / Konva 9.3 for the canvas renderer
- Yjs 13.6.20 (pinned exact — protocol compatibility with the sync server matters) +
  `y-indexeddb` for offline persistence
- `@hocuspocus/provider` 2.15.2 (pinned exact, matches the server version) for the
  WebSocket CRDT connection
- Matter.js 0.20 for the physics (throw / attract-repel / collide) mode
- Zustand for client state (per-field selectors, not whole-store destructuring)
- React Router 6 (route-level code splitting via `React.lazy`)
- Playwright 1.62 (dev-only) for the live-stack verification scripts in `apps/web/scripts`

**Backend API** (`apps/api`)

- NestJS 10 (Express platform), `class-validator` / `class-transformer` for request DTOs
- `@nestjs/throttler` with a custom Redis-backed storage (Lua script via `ioredis`) for
  rate limiting
- `jsonwebtoken` (HS256) for access/refresh JWTs, `bcryptjs` for password hashing
- `helmet`, `nestjs-pino` / `pino-http` for security headers and structured logging
- `@sentry/node` for error tracking (optional, gated on `SENTRY_DSN`)
- `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` for presigned upload URLs
- `zod` for environment-variable validation (fails fast at boot, not at first request)

**Sync server** (`apps/sync`)

- `@hocuspocus/server` 2.15.2 + `@hocuspocus/extension-database` 2.15.2 (pinned exact)
- Custom single-queue/single-drain writer (`log-writer.ts`) for the append-only update
  log, so replay order can't invert under concurrent writes
- `jsonwebtoken` for connection auth, permission checks shared in spirit with the API
  (`permissions.ts`) so the WebSocket can never be more permissive than REST

**Worker** (`apps/worker`)

- BullMQ 5 + `ioredis` for scheduled jobs
- Incremental Yjs snapshot compaction (high-water-mark resume, optimistic-concurrency
  guarded write) and garbage collection of abandoned (never-confirmed) uploads

**Data**

- PostgreSQL 16 via Prisma ORM 5.22 (`@prisma/client`), schema/migrations in `packages/db`
- Redis 7 via `ioredis` — throttler storage (api) and job queue backing (worker)

**Storage**

- S3-compatible object storage behind a shared `@rcic/storage` package (used by
  `apps/api` and `apps/worker`): MinIO locally, Cloudflare R2 in production (same S3 API)
- `cockatiel` circuit breaker wrapping storage calls so a flaky object store degrades
  instead of cascading

**Infra / tooling**

- pnpm workspaces (pnpm 9.15.9 pinned via `packageManager`) — no Turborepo/Nx, plain
  `pnpm -r` / `pnpm --filter` orchestration
- Docker (multi-stage Alpine builds, one `Dockerfile` per app) + Docker Compose
  (infra-only and full-stack "profiles")
- GitHub Actions CI (`.github/workflows/ci.yml`): lint → build → migrate → test → audit,
  against real Postgres/Redis/MinIO service containers, then a conditional deploy job
- ESLint 10 (flat config, `typescript-eslint` + `eslint-plugin-react-hooks`) + Prettier 3
- Vitest 2.1 for unit/e2e tests (api, sync, worker, shared)
- Dependabot for weekly npm + GitHub Actions dependency PRs

**Deployment target**: Railway (api/sync/worker, one service per Dockerfile) + Vercel
(static web build). See the CI/CD notes under Troubleshooting/Contributing below —
deploy is currently gated on repo secrets that aren't set.

## Repository structure

pnpm workspaces, configured in [pnpm-workspace.yaml](pnpm-workspace.yaml):
`apps/*` and `packages/*`. Root scripts (in [package.json](package.json)) fan out with
`pnpm -r` / `pnpm --filter`; there is no Turborepo/Nx build-graph tool.

```
apps/web        Vite + React SPA — canvas, physics, offline, replay, auth pages,
                dashboard/projects UI                                    :5173 (dev)
apps/api        NestJS REST API — auth, rooms, projects, sharing,
                presigned uploads, health                                :3001
apps/sync       Hocuspocus WebSocket server — Yjs CRDT sync + persistence :3002
apps/worker     BullMQ background processor — snapshot compaction,
                abandoned-upload GC                                      (no HTTP port)
packages/db     Prisma schema, migrations, shared PrismaClient (@rcic/db)
packages/shared Zod schemas/types/limits shared by web, api, sync (@rcic/shared)
packages/storage S3 client wrapper (presigning, health check), used by
                api and worker (@rcic/storage)
docs/           SYSTEM.md, LOGIC.md, FEATURES.md (see links above), plus the
                original hackathon submission archive
```

## Prerequisites

Verified against `engines`/`packageManager` in [package.json](package.json), the
lockfile, and `.github/workflows/ci.yml`:

- **Node 20+** (CI and this checkout both run Node 22.x — `node -v` here reports v22.20.0)
- **pnpm 9** (`packageManager` pins `pnpm@9.15.9` exactly; `corepack enable` will pick
  this up automatically)
- **Docker + Docker Compose v2** (for local Postgres/Redis/MinIO, or the fully
  containerized mode)

## Quick start (fastest path to a running app)

```bash
cp .env.example .env          # defaults already match docker-compose.yml
docker compose up -d          # postgres :5433, redis :6380, minio :9000/:9001
pnpm install
pnpm db:migrate                # applies packages/db/prisma/migrations
pnpm seed:demo                 # optional — creates rooms "demo" and "perf-150"
pnpm dev                       # builds packages, then runs api+sync+worker+web
```

Open **http://localhost:5173** — create a room (or, if seeded, go to
`/f/demo`) — then open the same room URL in a second browser window to see live
collaboration. `pnpm dev` builds `packages/*` first (their `dist/` output is what
the Node apps import), then runs all four apps in parallel dev mode.

## Full local development setup

### Environment variables

Every app reads a single root **`.env`** via `dotenv` (see `apps/*/src/env.ts`, which
resolve `../../.env` relative to the app's `cwd`) — there are no per-app `.env.example`
files, only the one at the repo root. All variables below are validated with `zod` at
process boot; a missing or malformed value prints the field and exits immediately
rather than failing on first request.

| Variable                              | Used by                        | Purpose                                                                                                        |
| ------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                      | api, sync, worker, packages/db | Postgres connection string                                                                                     |
| `REDIS_URL`                         | api, worker                    | Redis connection string (throttler storage, job queue)                                                         |
| `JWT_ACCESS_SECRET`                 | api, sync                      | Signs/verifies 1h access tokens (HS256). Must differ from`JWT_REFRESH_SECRET` — enforced at boot.           |
| `JWT_REFRESH_SECRET`                | api                            | Signs/verifies 30d refresh tokens                                                                              |
| `S3_ENDPOINT`                       | api, worker                    | Object storage endpoint — MinIO locally, R2 in prod                                                           |
| `S3_PUBLIC_URL`                     | api, worker                    | Public base URL for serving uploaded assets                                                                    |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | api, worker                    | Object storage credentials                                                                                     |
| `S3_BUCKET`                         | api, worker                    | Bucket name (`rcic-assets` locally, auto-created by the `minio-init` compose service)                      |
| `S3_REGION`                         | api, worker                    | Defaults to`auto`                                                                                            |
| `API_PORT`                          | api                            | Defaults to`3001`                                                                                            |
| `SYNC_PORT`                         | sync                           | Defaults to`3002`                                                                                            |
| `CORS_ORIGIN`                       | api                            | Comma-separated allowlist; each entry must be a real`scheme://host[:port]` origin or the API refuses to boot |
| `SENTRY_DSN`                        | api, sync, worker              | Optional — leave empty to disable error tracking                                                              |
| `VITE_API_URL`                      | web                            | REST API base URL (Vite only reads`VITE_*` vars)                                                             |
| `VITE_SYNC_URL`                     | web                            | WebSocket URL for the sync server (`ws://` locally, `wss://` in prod)                                      |

### Starting infra dependencies

```bash
docker compose up -d
```

Starts `postgres` (5433→5432), `redis` (6380→6379), `minio` (9000 API / 9001 console),
and a one-shot `minio-init` container that creates the `rcic-assets` bucket with an
anonymous-download policy. Check `docker compose ps` — `minio-init` should show
`Exited (0)`, everything else `healthy`.

### Running each app in dev mode

```bash
pnpm dev
```

runs `pnpm --filter "./packages/**" run build` (builds `@rcic/db`, `@rcic/shared`,
`@rcic/storage`) followed by `pnpm -r --parallel --filter "./apps/**" run dev`. To run
one app on its own (after the packages have been built at least once):

```bash
pnpm --filter @rcic/web run dev      # Vite dev server, :5173
pnpm --filter @rcic/api run dev      # nest start --watch, :3001
pnpm --filter @rcic/sync run dev     # tsx watch, :3002
pnpm --filter @rcic/worker run dev   # tsx watch, no HTTP port
```

### How the apps talk to each other locally

- **web → api**: REST over `VITE_API_URL` (`http://localhost:3001`)
- **web → sync**: WebSocket over `VITE_SYNC_URL` (`ws://localhost:3002`) via
  `@hocuspocus/provider`, authenticated with the access JWT
- **api / sync / worker → postgres**: `DATABASE_URL`
- **api / worker → redis**: `REDIS_URL`
- **api / worker → MinIO**: `S3_*` vars

### Seeding data

```bash
pnpm seed:demo
```

Runs `packages/db/scripts/seed-demo.ts` (idempotent — reuses rooms by slug). Creates:

- **`demo`** — a showcase canvas (sticky notes, shapes with physics, text, connectors,
  polygons/stars, a group)
- **`perf-150`** — 150 mixed objects, for the perf/viewport-culling check

Reachable at `/f/demo` and `/f/perf-150` once a dev server is running (the older
`/r/<slug>` URLs still work — `apps/web/src/main.tsx` redirects them client-side).

### Known local-only quirks

- **`@rcic/shared` is CommonJS** (`tsconfig.base.json` targets `commonjs`, for the Nest/
  Node apps), but `apps/web/vite.config.ts` aliases `@rcic/shared` straight to its TS
  source instead of the built `dist/` — Rollup's CJS named-export detection trips on
  the compiled output otherwise.
- **Windows + Docker**: pnpm's `node_modules` junctions break Docker's build-context
  loader, which is why `.dockerignore` excludes `**/node_modules`/`**/dist` and every
  Dockerfile does a fresh in-container `pnpm install` rather than copying host
  `node_modules`.
- **Windows + `pnpm build`**: `packages/db`'s build step runs `prisma generate`, which
  can `EPERM` if `apps/api`/`apps/sync`/`apps/worker` dev processes are still holding
  the query-engine DLL open. Stop them before rebuilding.
- **No React StrictMode** in `apps/web/src/main.tsx` — its dev-only double-mount would
  tear down and recreate the Hocuspocus WebSocket + IndexedDB connection on first load.
- **`apps/web/scripts/*.ts` need Chromium once**: these are Playwright drills, and
  nothing in `package.json` or CI runs `playwright install` for you — do it manually
  the first time (see Testing below).

## Running with Docker

**Infra only** (Postgres/Redis/MinIO, for use with `pnpm dev` above):

```bash
docker compose up -d
```

**Fully containerized** (builds and runs api/sync/worker/web from their production
Dockerfiles too — use this to sanity-check the actual deploy artifacts, not for
iterative development; there's no hot reload):

```bash
docker compose --profile full up --build
```

Brings up `api` (:3001), `sync` (:3002), and `web` served by nginx on **:4173**
(`apps/web/nginx.conf` — SPA fallback to `index.html`, immutable long-cache on hashed
assets, no-cache on `index.html` itself). `worker` has no exposed port.

## Common commands

Root ([package.json](package.json)):

| Command              | Does                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm dev`         | Build packages, then run all apps in parallel dev mode                                        |
| `pnpm build`       | `pnpm -r run build` — every workspace, packages first (via dependency order)               |
| `pnpm typecheck`   | `pnpm -r run typecheck`                                                                     |
| `pnpm test`        | `pnpm -r --if-present run test` — runs api/sync/worker/shared (web has no `test` script) |
| `pnpm lint`        | `prettier --check "**/*.{ts,tsx,md,json,yml,yaml,css,html}"` then `eslint .`              |
| `pnpm format`      | Same glob,`prettier --write`                                                                |
| `pnpm db:generate` | `prisma generate` (`packages/db`)                                                         |
| `pnpm db:migrate`  | `prisma migrate dev` against the root `.env`                                              |
| `pnpm db:deploy`   | `prisma migrate deploy` (no interactive prompts — used in CI/Docker)                       |
| `pnpm seed:demo`   | Runs`packages/db/scripts/seed-demo.ts`                                                      |

Per-app, run any script with `pnpm --filter <name> run <script>`, e.g.
`pnpm --filter @rcic/api run test` or `pnpm --filter @rcic/web run build`. Package
names: `@rcic/web`, `@rcic/api`, `@rcic/sync`, `@rcic/worker`, `@rcic/db`,
`@rcic/shared`, `@rcic/storage`.

## Testing

**Automated (`pnpm test`)** — Vitest, `.spec.ts`/`.test.ts` files colocated with source:

- `apps/api`: `src/auth/auth.service.spec.ts` (unit) and `test/*.e2e.spec.ts` (full
  HTTP e2e — auth, rooms, uploads, throttling — against real Postgres/Redis/MinIO, not
  mocks; `fileParallelism: false` since the e2e suite shares one database)
- `apps/sync`: `log-writer.test.ts`, `pending-connections.test.ts`, `ttl-cache.test.ts`
- `apps/worker`: `compact.test.ts`
- `packages/shared`: `index.test.ts`

`apps/web` has no `test` script, so it's skipped by the root `pnpm test` (`--if-present`).

CI (`.github/workflows/ci.yml`) runs against real `postgres`/`redis`/`bitnami/minio`
service containers on every push to `main` and every PR: `pnpm lint` → `pnpm build`
→ `prisma migrate deploy` → `pnpm test` → `pnpm audit --prod --audit-level=high`
(audit is visibility-only, `continue-on-error`).

**Manual live-stack drills (`apps/web/scripts/*.ts`)** — Playwright scripts that assert
behavior against a *running* dev stack rather than mocks. Not run in CI; run them
yourself after `pnpm dev` is up:

```bash
npx playwright install chromium   # once
npx tsx apps/web/scripts/sync-test.ts <slug> <tokenA> <tokenB>
```

| Script                        | Proves                                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `sync-test.ts`              | Two-client Yjs sync via Hocuspocus, plus the API history endpoint logs actor-attributed updates                      |
| `collab-drill.ts`           | Live intermediate state (e.g. mid-resize) is visible to a peer, not just the end state                               |
| `permissions-drill.ts`      | The sync server itself enforces view/edit permissions on share links — not just the UI                              |
| `recovery-test.ts`          | A fresh client recovers room state from the Postgres snapshot after a sync-server restart, and a bad JWT is rejected |
| `outage-drill.ts`           | Collaboration keeps working while Postgres is down; a bad JWT is still rejected                                      |
| `replay-recording-check.ts` | The replay-to-WebM export produces a real, non-empty WebM file                                                       |
| `shots.ts`                  | Screenshots public + signed-in pages (dashboard, project, settings) for layout regressions                           |
| `workspace-shots.ts`        | Screenshots workspace-only surfaces (style panel image controls, voice-note card, shortcut sheet, replay dialog)     |

Each script's own header comment has exact usage/arguments.

## Troubleshooting

- **"Invalid environment configuration" and the process exits** — one of the `zod`
  schemas in `apps/*/src/env.ts` rejected a value; the printed field list says which.
  Common cause: `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are identical (rejected on
  purpose — the same secret would make a refresh token a valid access token/WS
  credential too).
- **CORS errors in the browser console** — `CORS_ORIGIN` in `.env` must be an exact
  `scheme://host[:port]` match for the web origin (no path, no trailing slash); the API
  validates this shape at boot and will refuse to start on a malformed entry.
- **Port already in use** — this stack claims 5173 (web), 3001 (api), 3002 (sync), 5433
  (Postgres, mapped from the container's 5432 — so a host Postgres on the default port
  doesn't conflict), 6380 (Redis, same mapping pattern from 6379), 9000/9001 (MinIO),
  and 4173 (web, Docker "full" profile only).
- **`prisma generate` fails with EPERM (Windows)** — a running `apps/api`/`apps/sync`/
  `apps/worker` dev process is holding the query-engine DLL. Stop `pnpm dev` first,
  then rebuild.
- **Uploads 403 or never appear** — check `docker compose ps`: `minio-init` must have
  exited 0 (bucket + anonymous-download policy created) before `S3_*` calls will work.
- **Blank canvas / WebSocket never connects** — check `VITE_SYNC_URL`'s scheme: `ws://`
  locally, `wss://` only behind real TLS; a scheme mismatch fails silently in most
  browsers rather than raising an obvious error.
- **`docker compose --profile full up --build` behaves oddly on Windows** — pnpm's
  `node_modules` junctions can break Docker's build-context loader; this is why
  `.dockerignore` excludes `node_modules`/`dist` entirely and every image installs
  fresh inside the container. If you hit context errors, confirm you're not
  overriding `.dockerignore` locally.
- **A Playwright drill script hangs or errors immediately** — Chromium isn't
  installed yet (`npx playwright install chromium`), or the dev stack (`pnpm dev`)
  isn't actually up on the ports the script expects (`SYNC_URL`/`API_URL` env vars,
  defaulting to `localhost:3002`/`localhost:3001`).

## Contributing

Enforced by CI (`.github/workflows/ci.yml`) on every push to `main` and every PR:
`pnpm lint` (Prettier check + ESLint), `pnpm build` (includes typecheck across all
workspaces), and `pnpm test` against real service containers. There is no committed
Prettier config — it runs with Prettier's defaults — and no `.editorconfig`, commit-
message convention, or pre-commit hook (no Husky/lint-staged) configured in this repo,
so `pnpm lint` and `pnpm format` before pushing are the only enforced gates in
practice. Dependabot (`.github/dependabot.yml`) opens weekly grouped minor/patch PRs
for npm and GitHub Actions dependencies.

## License

No `LICENSE` file is present in this repository.
