# 🎨 CanvasTogether

A real-time collaborative **infinite canvas**. Create a room, share the link, and work
together: shapes, text, sticky notes, images, voice notes — with live cursors, a minimap
radar, offline support, session replay, and a physics engine so you can _throw_ objects
at each other.

## Features

| Area                    | What you get                                                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real-time collaboration | CRDT-based sync (Yjs + Hocuspocus): conflict-free concurrent editing, live cursors, presence avatars, follow-a-user                                             |
| Infinite canvas         | Smooth wheel/pinch zoom, pan, viewport culling — comfortable with 150+ objects (seeded perf room to prove it)                                                   |
| Object types            | Shapes (rect/ellipse/triangle), text, sticky notes, images, audio voice notes                                                                                   |
| Editor                  | Multi-select marquee, resize/rotate transformer, per-user undo/redo, duplicate, z-order, style panel, keyboard shortcuts                                        |
| Physics                 | Matter.js: throw objects (🎯), attract/repel force field (🧲), collisions; in-flight positions ride the awareness channel, resting positions commit to the CRDT |
| Mini-map + radar        | Live layout plus every user's viewport and cursor; click to jump                                                                                                |
| Offline                 | y-indexeddb local persistence; edit offline, changes merge on reconnect                                                                                         |
| Time travel             | Append-only update log replayed in a scrubber (⏱) from the room's first edit                                                                                    |
| Export                  | PNG (untainted, includes uploaded images), SVG, JSON                                                                                                            |
| Auth                    | Guest mode + username; 1h access / 30d refresh JWTs, silent rotation                                                                                            |

## Quick start (local)

Prereqs: Node ≥ 20, pnpm 9, Docker.

```bash
cp .env.example .env          # defaults match docker-compose
docker compose up -d          # postgres + redis + minio (bucket auto-created)
pnpm install
pnpm db:migrate               # prisma migrate dev
pnpm seed:demo                # optional: /r/demo and /r/perf-150
pnpm dev                      # builds packages, starts api+sync+worker+web
```

Open http://localhost:5173 — create a room, then open the same room link in a second
browser window to see live collaboration.

Fully containerized instead: `docker compose --profile full up --build` → web on
http://localhost:4173.

## Architecture

```
apps/web      Vite + React + react-konva SPA (canvas, physics, offline, replay)
apps/api      NestJS REST — auth, rooms, presigned uploads, history  :3001
apps/sync     Hocuspocus WebSocket server — Yjs sync + persistence   :3002
apps/worker   BullMQ — periodic snapshot compaction
packages/db   Prisma schema + shared client (Postgres)
packages/shared  zod schemas, types, limits shared by all apps
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data flow, failure-mode table, and
dependency exit plans.

## Verification

- `pnpm lint` / `pnpm build` / `pnpm test` — what CI runs
- `apps/web/scripts/sync-test.ts` — two-client end-to-end sync + audit-log check
- `apps/web/scripts/recovery-test.ts` — bad-JWT rejection + snapshot recovery after a
  sync-server restart
- `/health` on api (db/redis/storage component status) and sync

## Deployment

- **Backend** (api, sync, worker): Railway — each service builds from its own
  `Dockerfile`; `prisma migrate deploy` runs before API rollout. Attach Railway
  Postgres + Redis; point `S3_*` at Cloudflare R2 (same S3 API as local MinIO).
- **Frontend**: Vercel (static Vite build; set `VITE_API_URL`, `VITE_SYNC_URL`).
- **CI/CD**: `.github/workflows/ci.yml` — lint → build → test → audit, then deploys
  on `main` when `RAILWAY_TOKEN` / `VERCEL_TOKEN` secrets exist.
- Sentry: set `SENTRY_DSN` on api/sync/worker.
