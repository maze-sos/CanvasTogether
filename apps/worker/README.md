# @rcic/worker

BullMQ background processor. Two repeating jobs, no HTTP server, no request path:

- `compact-snapshots` (every 5 minutes) — incrementally folds `UpdateLog` rows into
  each room's `DocSnapshot`, without ever deleting log history.
- `gc-assets` (hourly) — deletes upload rows whose presigned URL was never used,
  checking the bucket first so a lost confirmation call never loses a real upload.

See [docs/LOGIC.md](../../docs/LOGIC.md#snapshot-compaction-appsworkersrccompactts) for
why compaction is incremental and race-safe against `apps/sync`'s own snapshot writes.

## Run in isolation

Needs Postgres, Redis, and S3-compatible storage reachable.

```bash
docker compose up -d
pnpm --filter @rcic/db run migrate:dev
pnpm --filter @rcic/worker run dev   # tsx watch — runs both jobs on their schedules immediately
```

There's no way to trigger a single job run manually from the CLI; the fastest way to
see behavior is to seed some `UpdateLog` rows or a `pending` `Asset` row and wait for
the schedule (or shorten the intervals in `src/index.ts` locally).

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/worker run dev` | `tsx watch src/index.ts` |
| `pnpm --filter @rcic/worker run build` | `tsc` → `dist/` |
| `pnpm --filter @rcic/worker run start` | Runs the built `dist/index.js` |
| `pnpm --filter @rcic/worker run typecheck` | `tsc --noEmit` |
| `pnpm --filter @rcic/worker run test` | Vitest — `compact.test.ts` covers the pure merge/planning logic (`mergeUpdates`, `planCompaction`) with no database |

## Depends on

- `@rcic/db`, `@rcic/storage` (workspace packages).
- Postgres, Redis (BullMQ's queue backend — **not optional**, unlike its use
  elsewhere in this system), S3-compatible storage.
- Optionally Sentry (`SENTRY_DSN`).

## Depended on by

- Nothing calls this service directly — it's a standalone scheduled processor.
  `apps/sync` and `apps/api` share the Postgres/S3 state it maintains, but neither
  invokes it.

## Structure

- `src/index.ts` — BullMQ `Queue`/`Worker` setup, job scheduling
  (`upsertJobScheduler`), retry policy (3 attempts, exponential backoff), graceful
  shutdown.
- `src/jobs.ts` — `compactSnapshots`, `gcPendingAssets`: the Postgres/S3-touching job
  bodies.
- `src/compact.ts` — pure logic split out of `jobs.ts` specifically so it's testable
  without a database: `mergeUpdates` (Yjs update folding), `planCompaction`
  (high-water-mark comparison).
- `src/env.ts` — zod-validated environment, fails fast at boot.
