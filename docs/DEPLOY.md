# Deployment

This document describes what this repo's own config actually does to move a commit into a
running production system — not a generic guide for this stack. Every claim below is cited to
the file that implements it.

## Overview

Four independently deployable units, each built from its own multi-stage `Dockerfile` and
deployed by the single pipeline in [.github/workflows/ci.yml](.github/workflows/ci.yml):

| Unit          | Source                                                     | Deploys to |
| ------------- | ----------------------------------------------------------- | ---------- |
| `api`         | [apps/api](apps/api) → [apps/api/Dockerfile](apps/api/Dockerfile)     | Railway    |
| `sync`        | [apps/sync](apps/sync) → [apps/sync/Dockerfile](apps/sync/Dockerfile) | Railway    |
| `worker`      | [apps/worker](apps/worker) → [apps/worker/Dockerfile](apps/worker/Dockerfile) | Railway |
| `web`         | [apps/web](apps/web)                                          | Vercel     |

There is no staging environment anywhere in the config — the only pipeline target is
production, gated on pushes to `main`.

## Deployment targets

**api, sync, worker → Railway.** [ci.yml:104-110](.github/workflows/ci.yml#L104-L110) runs
`railway up --ci --service <name>` for each. There is no `railway.json`/`railway.toml` in the
repo, so Railway's per-service build source (which Dockerfile each service builds from) is
configured on the Railway dashboard, not in-repo — the workflow comment at
[ci.yml:89-91](.github/workflows/ci.yml#L89-L91) states "each Railway service is configured to
build from its own Dockerfile, so `railway up` just triggers the pipeline," which is a claim
about dashboard configuration this repo cannot itself verify. [apps/api/main.ts:20-21](apps/api/src/main.ts#L20-L21)
sets `app.set("trust proxy", 1)` with a comment confirming the app expects to sit behind a
Railway (and Vercel) proxy.

**web → Vercel.** [ci.yml:112-116](.github/workflows/ci.yml#L112-L116) runs
`vercel deploy --prod --cwd apps/web`. There is no `vercel.json` anywhere in the repo, so the
build is whatever Vercel's zero-config Vite framework preset does (detects
[apps/web/package.json](apps/web/package.json)'s `build`/`vite build`, serves `dist/`, and applies
its own default SPA rewrite) — this repo does not declare or control that behavior explicitly.
This is a second, separate build path from the containerized `apps/web/Dockerfile` used by
Docker Compose (see "Build process" below) — Vercel does not use that Dockerfile or
`apps/web/nginx.conf`.

The README ([README.md:64-72](README.md#L64-L72)) additionally states Railway Postgres/Redis
are attached, and `S3_*` is pointed at Cloudflare R2 in production instead of MinIO — this is
operational/dashboard configuration, not something enforced by any file in the repo.

## CI/CD pipeline

Single workflow, [.github/workflows/ci.yml](.github/workflows/ci.yml), two jobs.

**Trigger:** push to `main`, or any pull request ([ci.yml:3-6](.github/workflows/ci.yml#L3-L6)).

**Job `verify`** (runs on every push/PR): spins up ephemeral `postgres:16-alpine`,
`redis:7-alpine`, and `bitnami/minio:latest` service containers with health checks
([ci.yml:14-40](.github/workflows/ci.yml#L14-L40)), then runs, in order:
1. `pnpm install --frozen-lockfile`
2. `pnpm lint` (prettier --check + eslint)
3. `pnpm build` (builds all packages/apps — this is also where typecheck happens, per the step
   comment)
4. `pnpm --filter @rcic/db exec prisma migrate deploy` — applies migrations to the CI Postgres
   only, so the e2e suite has current schema
5. `pnpm test`
6. `pnpm audit --prod --audit-level=high` — `continue-on-error: true`, so a failing audit is
   visible in the run log but never blocks the job or the deploy that follows

Any of steps 2–5 failing fails the `verify` job, and since `deploy` has `needs: verify`
([ci.yml:93](.github/workflows/ci.yml#L93)), deploy never runs.

**Job `deploy`** (runs only if `verify` passed, only on `push` to `main` —
[ci.yml:94](.github/workflows/ci.yml#L94)):
- `RAILWAY_TOKEN` / `VERCEL_TOKEN` are read from repo secrets at job level
  ([ci.yml:98-100](.github/workflows/ci.yml#L98-L100)); the workflow comment explains why they
  must be job-scoped rather than step-scoped (a step's `if:` evaluates before that step's own
  `env:` exists, so a step-level guard on its own env var never fires).
- If `RAILWAY_TOKEN` is set, installs the Railway CLI and runs `railway up --ci` for `api`,
  `sync`, then `worker`, sequentially, in that order.
- If `VERCEL_TOKEN` is set, installs the Vercel CLI and deploys `apps/web` with
  `vercel deploy --prod`.
- If neither secret is set, both steps are skipped and the job succeeds having done nothing —
  i.e. deploy is currently opt-in per-repo depending on whether those secrets exist, and there
  is no failure/alert if they don't.

There is no separate build-artifact/push-to-registry step — `railway up` and `vercel deploy`
each trigger their own remote build from source, so the actual image build happens on Railway's
and Vercel's infrastructure, not in the GitHub Actions runner.

## Build process

Each backend service is built by a dedicated multi-stage Dockerfile with the same shape: a
`build` stage on `node:22-alpine` that installs the full workspace (frozen lockfile) and runs
`pnpm build` for its dependency chain, then a slim runtime stage that does a **second**,
production-only `pnpm install --frozen-lockfile --prod` (the comment in
[apps/api/Dockerfile:18](apps/api/Dockerfile#L18) notes `pnpm prune --prod` is a no-op in
pnpm workspaces, hence the fresh install) and copies over only the built `dist/` output from
the build stage.

- [apps/api/Dockerfile](apps/api/Dockerfile): runtime stage adds `openssl` (Prisma engine
  linkage), regenerates the Prisma client in the runtime stage itself so its native engine
  matches that stage's `openssl` build, drops to a non-root `app` user, and its `CMD` runs
  `prisma migrate deploy` before starting `node apps/api/dist/main.js`
  ([apps/api/Dockerfile:33-35](apps/api/Dockerfile#L33-L35)).
- [apps/sync/Dockerfile](apps/sync/Dockerfile): same shape, but its `CMD` is just
  `node apps/sync/dist/index.js` — it does **not** run migrations.
- [apps/worker/Dockerfile](apps/worker/Dockerfile): same shape, `CMD` is
  `node apps/worker/dist/index.js` — also does **not** run migrations.
- [apps/web/Dockerfile](apps/web/Dockerfile): single build stage on `node:22-alpine` that takes
  `VITE_API_URL`/`VITE_SYNC_URL` as build `ARG`s (baked into the static bundle at build time,
  since Vite only reads `VITE_*` vars at build), then a final `nginx:alpine` stage that copies
  the built `dist/` and [apps/web/nginx.conf](apps/web/nginx.conf) in. This Dockerfile is only
  used by `docker compose --profile full` — Vercel does not use it (see "Deployment targets").

**Local vs. production image identity:** the comment at
[apps/api/Dockerfile:1-2](apps/api/Dockerfile#L1-L2) explicitly claims "Railway and the compose
`full` profile build from this same file, so local and prod images are identical." This is true
for `api`/`sync`/`worker` as far as this repo controls it — [docker-compose.yml:64-131](docker-compose.yml#L64-L131)'s
`full` profile builds `api`, `sync`, and `worker` from the exact same `apps/*/Dockerfile` paths
Railway is described as using, with no separate dev-only Dockerfile anywhere in the repo. It is
**not** true for `web`: the Vercel production deploy does not go through
`apps/web/Dockerfile`/nginx at all, only the Compose `full` profile does, so "prod" for the
frontend is really two different build paths (Vercel's own build vs. this Dockerfile) that
happen to run the same `vite build`.

## Database migrations in deployment

Migrations run in exactly one place in the deploy path: inside the `api` container's `CMD`
( [apps/api/Dockerfile:35](apps/api/Dockerfile#L35) ):
```
cd packages/db && ./node_modules/.bin/prisma migrate deploy && cd /app && node apps/api/dist/main.js
```
This runs on every container start/redeploy of `api`, before the Nest app starts listening. If
`prisma migrate deploy` exits non-zero (e.g. a broken migration), the shell's `&&` chain stops
there — `node apps/api/dist/main.js` never runs, so the container exits without ever binding a
port, and Railway will see it as a failed deploy/restart loop rather than a boot into a
broken-schema app.

Two consequences that follow directly from the CI job ordering
([ci.yml:104-110](.github/workflows/ci.yml#L104-L110)):
- `sync` and `worker` do **not** run `prisma migrate deploy` themselves — they only run
  `prisma generate` at build time (client codegen), not `migrate deploy`. They rely entirely on
  the `api` container having applied the schema.
- The three `railway up` calls are issued sequentially in the workflow step (`api`, then
  `sync`, then `worker`), but each `railway up --ci` invocation triggers Railway's own
  independent build+deploy for that service. Nothing in this workflow makes `sync`'s or
  `worker`'s rollout wait for `api`'s migration to actually finish applying — the ordering in
  the shell script is not a guarantee that `api`'s new schema is live in Postgres before `sync`
  or `worker` start serving against it.

## Environment variables & secrets

Cross-referenced against each app's `env.ts` (zod-validated, fail-fast on boot) and
[.env.example](.env.example):

**api** ([apps/api/src/env.ts](apps/api/src/env.ts)): `DATABASE_URL`, `REDIS_URL`,
`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (must differ from `JWT_ACCESS_SECRET`, enforced by a
`.refine`), `S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`,
`S3_REGION` (default `auto`), `API_PORT` (default `3001`), `CORS_ORIGIN` (comma-separated,
each entry validated as a real origin or `*`), `SENTRY_DSN` (optional, must be a URL or empty
string), `NODE_ENV` (enum, default `development`). Missing/invalid values print every issue and
`process.exit(1)` before the app binds a port.

**sync** ([apps/sync/src/env.ts](apps/sync/src/env.ts)): `DATABASE_URL`, `JWT_ACCESS_SECRET`,
`SYNC_PORT` (default `3002`), `SENTRY_DSN` (optional), `NODE_ENV`. Notably does not require
`REDIS_URL` or any `S3_*` var — sync only touches Postgres.

**worker** ([apps/worker/src/env.ts](apps/worker/src/env.ts)): `DATABASE_URL`, `REDIS_URL`,
`S3_ENDPOINT`, `S3_PUBLIC_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_REGION`,
`SENTRY_DSN` (optional), `NODE_ENV`. No `JWT_*` — the worker never authenticates a user. The
`S3_*` vars are required because [docker-compose.yml:117-119](docker-compose.yml#L117-L119)'s
comment confirms the worker deletes objects for never-confirmed uploads, so it needs storage
credentials too.

**web**: build-time only, baked into the static bundle — `VITE_API_URL`, `VITE_SYNC_URL`
(read via `import.meta.env` per [apps/web/vite-env.d.ts](apps/web/src/vite-env.d.ts) and consumed
in [apps/web/src/lib/api.ts](apps/web/src/lib/api.ts) / [apps/web/src/yjs/room.ts](apps/web/src/yjs/room.ts)).
Passed as Docker build `ARG`s in the Compose `full` profile
([docker-compose.yml:138-140](docker-compose.yml#L138-L140)); for the actual Vercel deploy path
these must be set as Vercel project environment variables (there is no `vercel.json` to declare
them, and the CI workflow's `vercel deploy` step passes none explicitly), which the repo does
not enforce or verify.

**Secrets supply chain in the pipeline:** GitHub Actions repo secrets `RAILWAY_TOKEN` and
`VERCEL_TOKEN` are the only secrets the workflow itself handles
([ci.yml:99-100](.github/workflows/ci.yml#L99-L100)); all app-level secrets
(`JWT_*`, `S3_*`, `DATABASE_URL`, etc.) are **not** passed through GitHub Actions at
all — they're expected to already exist as environment variables on the Railway service
(Railway's own variable store) since `railway up` only pushes code/triggers a build, it does not
set app env vars. This repo contains no evidence of how those Railway-side variables are
provisioned (no Terraform/IaC, no `railway.json`) — that step is entirely manual/dashboard-based
today.

## Zero-downtime / rollout behavior

- **api**: [apps/api/src/main.ts:37](apps/api/src/main.ts#L37) calls
  `app.enableShutdownHooks()`, which wires Nest's `onModuleDestroy` lifecycle
  (e.g. [apps/api/src/redis/redis.service.ts:87](apps/api/src/redis/redis.service.ts#L87)) into
  `SIGTERM`/`SIGINT`, letting in-flight connections/resources close before exit. There is no
  custom drain/in-flight-request wait beyond what Nest's default shutdown hooks provide.
- **sync**: has explicit custom graceful shutdown at
  [apps/sync/src/index.ts:284-303](apps/sync/src/index.ts#L284-L303) — on `SIGTERM`/`SIGINT` it
  calls `server.destroy()`, flushes the bounded log-writer buffer, disconnects Prisma, then
  flushes Sentry before `process.exit(0)`. The comment there states this exists specifically so
  a redeploy doesn't "silently drop the last seconds of edits," i.e. this is deliberately built
  to protect in-flight collaborative editing sessions during a rollout.
- **worker**: same pattern at
  [apps/worker/src/index.ts:78-95](apps/worker/src/index.ts#L78-L95) — closes the BullMQ
  `Worker` (lets the current job finish), disconnects Prisma and Redis, flushes Sentry.
- **Health-check-gated rollout on the platform side:** api exposes `/health/live` and
  `/health/ready` ( [apps/api/src/health/health.controller.ts](apps/api/src/health/health.controller.ts) ),
  explicitly designed per its own doc comment so an orchestrator can distinguish "process alive"
  from "should receive traffic" (`/health/ready` fails if Postgres is down). sync exposes the
  same shape at `/health/ready` and `/health/live`
  ([apps/sync/src/index.ts:242-278](apps/sync/src/index.ts#L242-L278)). **However**, there is no
  `railway.json`/`railway.toml` or any other in-repo config that wires these paths into
  Railway's health-check/rollout settings — if that gating exists in production it is configured
  only on the Railway dashboard, unverifiable from this repo. `worker` and `web` expose no
  health endpoint at all.

## Rollback

The repo provides no rollback tooling, script, or documented procedure. Rollback for `api`,
`sync`, `worker` would rely entirely on Railway's own deployment history/rollback UI (outside
this repo); rollback for `web` on Vercel's own deployment history/promote-previous-deployment
feature. Nothing in `ci.yml` or elsewhere automates re-running a deploy for a specific prior
commit, and there is no tagged-release flow — the only deploy trigger is "latest push to
`main`."

## Health checks & monitoring in production

- **Endpoints:** `api` — `/health/live`, `/health/ready`, `/health` (full component report:
  db/redis/storage, per [apps/api/src/health/health.controller.ts](apps/api/src/health/health.controller.ts)).
  `sync` — `/health/live`, `/health/ready`, and its base `/health` (db status + pending/dropped
  log-write counters, per [apps/sync/src/index.ts:242-278](apps/sync/src/index.ts#L242-L278)).
  No health endpoint exists for `worker` or `web`.
- **Error tracking:** Sentry is wired in `api`, `sync`, and `worker` via each app's
  `instrument.ts`, gated on the optional `SENTRY_DSN` env var (empty/unset disables it per each
  `env.ts` schema). All three also flush Sentry on `uncaughtException`/shutdown before exiting.
  No Sentry integration exists in `web`.
- **Platform-level uptime monitoring/alerting:** none found in the repo — no status-check
  workflow, no external monitoring config, no alert-routing config. Anything beyond the
  in-app health endpoints and Sentry would be configured outside this repo (Railway/Vercel
  dashboards or a third-party service), and there's no evidence here of what, if anything, is
  configured.

## Manual deployment

The same CLI commands the pipeline uses are directly usable by hand and are the only
manual path this repo actually supports (both CLIs are only installed ad hoc inside the
workflow, not pinned as devDependencies):
```bash
npm i -g @railway/cli
railway up --ci --service api
railway up --ci --service sync
railway up --ci --service worker

npm i -g vercel
vercel deploy --prod --cwd apps/web
```
These require a Railway/Vercel login or token in the local environment; nothing beyond what
[ci.yml](.github/workflows/ci.yml) already runs is documented or scripted for a manual path.

## Local reproduction of the production build

`docker compose --profile full up --build` ([docker-compose.yml:63-146](docker-compose.yml#L63-L146))
builds and runs `api`, `sync`, `worker`, and `web` from the exact same Dockerfiles described
above, alongside `postgres`, `redis`, and `minio` (with a `minio-init` one-shot container that
creates and opens the bucket). This is a genuine equivalent of the `api`/`sync`/`worker`
production images (same Dockerfiles, same build stages) — confirmed by the shared-Dockerfile
comment cited earlier. It is **not** equivalent for `web`: the compose `full` profile serves
`web` via the `nginx:alpine` stage in `apps/web/Dockerfile`, whereas actual production `web` is
built and served by Vercel's own pipeline, which never touches that Dockerfile or
`apps/web/nginx.conf`.

## Known deployment risks / gaps

- **No staging environment.** The only pipeline destination is production on push to `main`;
  a bad merge to `main` that passes `verify` deploys straight to production.
- **Silent no-op deploy.** If `RAILWAY_TOKEN`/`VERCEL_TOKEN` are unset, the `deploy` job "passes"
  having deployed nothing, with no failure or notification — someone could believe main is
  auto-deploying when it isn't.
- **No rollback automation.** Rollback depends entirely on manually operating the Railway/Vercel
  dashboards; nothing in-repo supports redeploying a specific prior commit.
- **Migration/rollout race.** `sync` and `worker` deploy independently of `api` and never run
  migrations themselves; nothing in the pipeline enforces that `api`'s `prisma migrate deploy`
  has completed before `sync`/`worker`'s new code (which may assume the new schema) starts
  serving traffic.
- **Health-check gating unverifiable.** Both `api` and `sync` expose `/health/ready` clearly
  designed for orchestrator use, but with no `railway.json`/`railway.toml` in the repo, whether
  Railway is actually configured to gate rollout/routing on these endpoints can't be confirmed
  from the codebase — it's either configured only on the dashboard or not configured at all.
- **No health endpoint for `worker` or `web`.** A hung worker process or a broken static deploy
  has no in-app signal for a platform health check to catch.
- **Audit step never blocks.** `pnpm audit --prod --audit-level=high` runs with
  `continue-on-error: true`, so a high-severity dependency vulnerability is visible in CI logs
  but never prevents a deploy.
- **Vercel config is entirely implicit.** With no `vercel.json`, SPA routing/rewrites, headers,
  and env vars for the frontend all depend on Vercel's zero-config defaults matching what
  `apps/web/nginx.conf` does explicitly for the Compose path (SPA fallback, cache headers) —
  there's no in-repo guarantee the two stay equivalent.
- **App secrets aren't provisioned by this repo at all.** Only `RAILWAY_TOKEN`/`VERCEL_TOKEN`
  flow through GitHub Actions; every app-level secret (JWT signing keys, DB/Redis URLs, S3/R2
  keys, Sentry DSN) must already be set on the Railway service and as Vercel project env vars
  by hand, with no Infrastructure-as-code or checked-in template beyond `.env.example` to keep
  that in sync.
