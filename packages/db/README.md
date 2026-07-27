# @rcic/db

Prisma schema, migrations, and a single shared `PrismaClient` instance (one per
process, re-exported) used identically by `apps/api`, `apps/sync`, and `apps/worker`.
Also owns the demo-data seed script.

See [ARCHITECTURE.md](../../ARCHITECTURE.md#data-model) for the schema overview and
the reasoning behind its less-obvious shapes (`Room` keeping its name, nullable
`projectId`, `ShareLink` vs. `ProjectMember`, why `UpdateLog` is never deleted).

## Run in isolation

```bash
docker compose up -d              # postgres, from the repo root
pnpm --filter @rcic/db run migrate:dev
pnpm --filter @rcic/db run seed   # optional — seeds "demo" and "perf-150" rooms
```

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/db run generate` | `prisma generate` — regenerates the client from `prisma/schema.prisma` |
| `pnpm --filter @rcic/db run build` | `prisma generate` then `tsc` — produces `dist/` |
| `pnpm --filter @rcic/db run migrate:dev` | `prisma migrate dev` against the root `.env` — interactive, for local schema changes |
| `pnpm --filter @rcic/db run migrate:deploy` | `prisma migrate deploy` — applies pending migrations non-interactively (what CI and every Dockerfile's boot `CMD` use) |
| `pnpm --filter @rcic/db run seed` | Runs `scripts/seed-demo.ts` — idempotent, reuses rooms by slug |
| `pnpm --filter @rcic/db run typecheck` | `tsc --noEmit` |

No automated tests in this package — its correctness is exercised indirectly by every
consumer's own e2e suite (particularly `apps/api/test/*.e2e.spec.ts`, which runs
against a real migrated database).

## Depends on

- `@prisma/client` + `prisma` (the only two runtime dependencies).
- A reachable Postgres via `DATABASE_URL` for anything beyond `generate`/`build`.

## Depended on by

- `apps/api`, `apps/sync`, `apps/worker` — all three import `{ prisma }` from
  `@rcic/db` directly; there is no repository/DAO layer in between.

## Structure

- `prisma/schema.prisma` — the schema. Read the inline comments on `Room`, `ShareLink`,
  `UpdateLog`, `CompactionState`, and `Asset` — each documents a non-obvious design
  choice at the point it's made.
- `prisma/migrations/` — three migrations to date: initial schema, an indexing/
  compaction/asset-status hardening pass, and the accounts/projects/sharing addition.
- `src/index.ts` — the shared `PrismaClient` singleton and a re-export of everything
  from `@prisma/client` (so consumers get generated types from one place).
- `scripts/seed-demo.ts` — builds two rooms' worth of Yjs document state directly
  (bypassing the API/sync layer entirely) and writes them as `DocSnapshot` rows.
