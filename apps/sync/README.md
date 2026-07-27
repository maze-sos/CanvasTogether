# @rcic/sync

Hocuspocus WebSocket server: holds every open room's Yjs document in memory,
authenticates connections, enforces read-only access for viewers, and persists both a
compacted snapshot and an append-only update log to Postgres.

See [ARCHITECTURE.md](../../ARCHITECTURE.md) for how this fits with `apps/api` and
`apps/worker`, and [docs/LOGIC.md](../../docs/LOGIC.md) for the update-log ordering
guarantee and the access-control rules this process enforces.

## Run in isolation

Needs Postgres reachable and `JWT_ACCESS_SECRET` matching whatever `apps/api` issues
tokens with (it only ever verifies access tokens, never issues them).

```bash
docker compose up -d
pnpm --filter @rcic/db run migrate:dev
pnpm --filter @rcic/sync run dev     # tsx watch, :3002
```

Connect a client with a valid access JWT as the Hocuspocus provider's `token`
(optionally JSON-wrapped with a `share` token — see
[apps/web/src/yjs/room.ts](../web/src/yjs/room.ts)).

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/sync run dev` | `tsx watch src/index.ts` |
| `pnpm --filter @rcic/sync run build` | `tsc` → `dist/` |
| `pnpm --filter @rcic/sync run start` | Runs the built `dist/index.js` |
| `pnpm --filter @rcic/sync run typecheck` | `tsc --noEmit` |
| `pnpm --filter @rcic/sync run test` | Vitest unit tests for `log-writer`, `pending-connections`, `ttl-cache` (no live Postgres needed — these are pure-logic tests with injected dependencies) |

For behavior that only exists with a real running stack (two-client convergence,
permission enforcement, restart recovery), see the Playwright drills in
[apps/web/scripts](../web/scripts) and the table in
[docs/SYSTEM.md](../../docs/SYSTEM.md#verification-scripts-appswebscripts).

## Depends on

- `@rcic/db`, `@rcic/shared` (workspace packages).
- Postgres at runtime. **Not** Redis, and **not** `@rcic/storage`/S3 — this process
  never touches uploaded assets.
- Optionally Sentry (`SENTRY_DSN`).

## Depended on by

- `apps/web` (`HocuspocusProvider` in [yjs/room.ts](../web/src/yjs/room.ts)) — the only
  consumer.

## Structure

- `src/index.ts` — the Hocuspocus server config: the `Database` extension (snapshot
  fetch/store), `onAuthenticate` (JWT verify + access resolution + connection cap +
  read-only flag), `afterLoadDocument` (wires the update-log writer), `onRequest`
  (health endpoints served over the same HTTP port).
- `src/permissions.ts` — `resolveAccess`, a 30s-cached mirror of the API's
  `AccessService`.
- `src/log-writer.ts` — `UpdateLogWriter`: one queue, one drain loop, ordering and
  liveness guarantees documented in the file itself and in
  [docs/LOGIC.md](../../docs/LOGIC.md#update-log-write-path-durability-without-blocking-sync).
- `src/pending-connections.ts` — closes a connection-cap race between `onAuthenticate`
  and the document actually registering the socket.
- `src/ttl-cache.ts` — the slug→roomId and userId-exists lookup caches.
- `src/env.ts` — zod-validated environment, fails fast at boot.
