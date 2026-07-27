# @rcic/api

NestJS REST API: authentication, projects/files, sharing, presigned uploads, room
history, health checks. Stateless — every request is independently authorized from
its bearer JWT; it holds no in-memory session state and never touches a live Yjs
document directly.

See [ARCHITECTURE.md](../../ARCHITECTURE.md) for how this fits with `apps/sync` and
`apps/worker`, and [docs/LOGIC.md](../../docs/LOGIC.md) for the access-control and
refresh-token algorithms implemented here.

## Run in isolation

Needs Postgres, Redis, and an S3-compatible store reachable (see the root
[.env.example](../../.env.example) — this app reads the repo-root `.env`, not a local
one). From the repo root:

```bash
docker compose up -d                 # postgres, redis, minio
pnpm --filter @rcic/db run migrate:dev
pnpm --filter @rcic/api run dev      # nest start --watch, :3001
```

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/api run dev` | `nest start --watch` |
| `pnpm --filter @rcic/api run build` | `nest build` → `dist/` |
| `pnpm --filter @rcic/api run start` | Runs the built `dist/main.js` |
| `pnpm --filter @rcic/api run typecheck` | `tsc --noEmit` |
| `pnpm --filter @rcic/api run test` | Vitest — unit spec (`auth.service.spec.ts`) + full HTTP e2e (`test/*.e2e.spec.ts`) against real Postgres/Redis/MinIO |

## Depends on

- `@rcic/db` (Prisma client + schema), `@rcic/shared` (zod schemas, types, limits),
  `@rcic/storage` (S3 client wrapper) — all workspace packages, resolved via pnpm.
- Postgres, Redis, S3-compatible storage at runtime (env-configured — see
  [docs/SYSTEM.md](../../docs/SYSTEM.md#config-and-environment-variables)).
- Optionally Sentry (`SENTRY_DSN`).

## Depended on by

- `apps/web` (REST client, [lib/api.ts](../web/src/lib/api.ts) and
  [lib/session.ts](../web/src/lib/session.ts)).
- No other service calls this API — `apps/sync` and `apps/worker` talk to Postgres
  directly rather than through it.

## Structure

- `src/auth/` — guest/register/login, refresh rotation, profile, password change.
- `src/authz/access.service.ts` — the single access-resolution implementation this
  service uses (mirrored, not shared, in `apps/sync/src/permissions.ts` — see
  [docs/LOGIC.md](../../docs/LOGIC.md#access-control-a-single-set-of-rules-checked-twice)).
- `src/projects/` — projects, project files, members, share links.
- `src/rooms/` — legacy room creation/lookup, history pagination.
- `src/uploads/` — presign + confirm.
- `src/redis/` — the Redis client wrapper and the custom throttler storage.
- `src/health/` — `/health/live`, `/health/ready`, `/health`.
- `src/env.ts` — zod-validated environment, fails fast at boot.
