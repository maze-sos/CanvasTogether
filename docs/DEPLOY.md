# Deployment runbook (deferred work)

Everything needed to take CanvasTogether from "works locally" to "deployed and
defensible". Ordered — each step unblocks the next.

## 1. Git + GitHub (blocks everything else)

The repo currently has **zero commits**. CI, Dependabot, and deploys all hang off
GitHub.

```bash
git add -A
git commit -m "CanvasTogether: real-time collaborative infinite canvas"
git remote add origin <github-url>
git push -u origin main
```

- Confirm the CI `verify` job (lint → build → test → audit) goes green on push.
- Dependabot activates automatically once pushed (`.github/dependabot.yml`).

## 2. Fix the CI deploy job before first use

`.github/workflows/ci.yml` has one known issue in the `deploy` job:

1. **Step-level `env` in its own `if` is unreliable.** Replace
   `if: env.RAILWAY_TOKEN != ''` with `if: ${{ secrets.RAILWAY_TOKEN != '' }}`
   (same for `VERCEL_TOKEN`), or move the env block to job level.

Migrations need **no** CI step: `apps/api/Dockerfile`'s CMD already runs
`prisma migrate deploy` before starting the API, on every container boot. One
consideration for later: if the API is ever scaled to multiple Railway
replicas, each replica's boot runs `migrate deploy` concurrently against the
same database — Prisma's advisory locking makes that safe (not broken), but a
dedicated release-phase migration step is the cleaner pattern once replicas
exist.

## 3. Railway (api, sync, worker)

- Create a Railway project; add **Postgres** and **Redis** plugins.
- Three services, each building from its own Dockerfile:
  `apps/api/Dockerfile`, `apps/sync/Dockerfile`, `apps/worker/Dockerfile`.
- Env vars per service (see `.env.example` for the full list):
  - api: `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`,
    `S3_*`, `CORS_ORIGIN` (the Vercel URL), `API_PORT`, `SENTRY_DSN`
  - sync: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `SYNC_PORT`, `SENTRY_DSN`
  - worker: `DATABASE_URL`, `REDIS_URL`, `SENTRY_DSN`
- Generate real JWT secrets (`openssl rand -hex 32` each; access ≠ refresh).
- Add `RAILWAY_TOKEN` + `DATABASE_URL` as GitHub repo secrets.

## 4. Cloudflare R2 (⚠ silent-failure trap)

- Create bucket, generate S3 API token, point `S3_ENDPOINT`/`S3_ACCESS_KEY`/
  `S3_SECRET_KEY`/`S3_BUCKET` at it. `S3_PUBLIC_URL` = the bucket's public URL
  (enable public access or attach a custom domain).
- **Configure bucket CORS** — without this, image loads with
  `crossOrigin=anonymous` fail and **PNG export silently breaks** the moment a
  canvas contains one image:
  ```json
  [
    {
      "AllowedOrigins": ["https://<your-vercel-domain>"],
      "AllowedMethods": ["GET", "PUT"],
      "AllowedHeaders": ["*"],
      "MaxAgeSeconds": 3600
    }
  ]
  ```
- Verify after deploy: upload an image to a room, then PNG-export that room.

## 5. Vercel (web)

- Project root `apps/web`, framework Vite.
- Env: `VITE_API_URL=https://<api>.railway.app`,
  `VITE_SYNC_URL=wss://<sync>.railway.app` (note **wss**, not ws).
- SPA rewrite: all routes → `/index.html` (needed for `/r/:slug` deep links).
- Add `VERCEL_TOKEN` as a GitHub repo secret.
- Update the api service's `CORS_ORIGIN` to the final Vercel domain.

## 6. Sentry

- Create a Sentry project per process; set `SENTRY_DSN` on api/sync/worker
  (code is already wired — env only).
- **Web is not yet instrumented**: add `@sentry/react`, init in `main.tsx`
  behind `VITE_SENTRY_DSN` (dynamic import so the bundle stays lean when unset),
  and wrap the router with Sentry's error boundary.

## 7. Uptime monitoring

- BetterStack or UptimeRobot (free tier): monitors on
  `https://<api>/health` and `https://<sync>/health`, 1–5 min interval.
- The api health endpoint reports per-component booleans (db/redis/storage) —
  alert on `status != "ok"`.

## 8. Seed + smoke test the deployed stack

```bash
DATABASE_URL=<railway-postgres-url> pnpm --filter @rcic/db run seed
```

Post-deploy verification checklist (the plan's items that require prod):

- [ ] `/health` green on both deployed URLs
- [ ] Two browsers on the Vercel URL, same room: live sync + cursors
- [ ] Redeploy the sync service mid-session → no lost edits after reconnect
      (SIGTERM flush)
- [ ] DevTools offline → edit → reconnect → edits merge in the other window
- [ ] PNG export of a room containing an **R2** image downloads untainted
- [ ] Time-travel replay works against prod history
- [ ] Rate limit: >10 guest logins/min returns 429
- [ ] `/r/demo` and `/r/perf-150` load; pan/zoom smooth on perf room
