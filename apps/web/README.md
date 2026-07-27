# @rcic/web

The browser client: a Vite + React SPA. Renders the canvas (`react-konva`/Konva),
holds the Yjs document and its Hocuspocus connection, runs client-side physics
(Matter.js), persists offline (`y-indexeddb`), and implements export/replay — plus the
public site (landing, tutorials), auth pages, and the dashboard/projects UI. Has no
authority of its own: every access decision is enforced by `apps/api` (REST) or
`apps/sync` (WebSocket), never assumed client-side.

See [docs/FEATURES.md](../../docs/FEATURES.md) for the full feature list and
[docs/LOGIC.md](../../docs/LOGIC.md) for how canvas objects, groups, sections and
comments are actually modeled.

## Run in isolation

Needs `apps/api` and `apps/sync` reachable at the URLs in `VITE_API_URL`/
`VITE_SYNC_URL` (see the root `.env`) — this app has no backend of its own.

```bash
pnpm --filter @rcic/web run dev      # Vite dev server, :5173
```

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/web run dev` | Vite dev server |
| `pnpm --filter @rcic/web run build` | `tsc --noEmit` then `vite build` → `dist/` |
| `pnpm --filter @rcic/web run preview` | Serves the built `dist/` locally (`:4173`) |
| `pnpm --filter @rcic/web run typecheck` | `tsc --noEmit` |

No `test` script exists for this package — it's skipped by the root `pnpm test`
(`--if-present`). Behavioral verification instead comes from the Playwright drills in
`scripts/`, run against a live `pnpm dev` stack (see the table in
[docs/SYSTEM.md](../../docs/SYSTEM.md#verification-scripts-appswebscripts)):

```bash
npx playwright install chromium   # once
npx tsx scripts/sync-test.ts <slug> <tokenA> <tokenB>
```

## Depends on

- `@rcic/shared` (types, zod schemas, limits) — consumed as **TypeScript source**, not
  the built CJS `dist/`, via a Vite alias in [vite.config.ts](vite.config.ts) (Rollup's
  CJS named-export detection doesn't handle the compiled output correctly).
- `apps/api` over REST (`VITE_API_URL`), `apps/sync` over WebSocket (`VITE_SYNC_URL`).
- Direct browser→S3 uploads via presigned URLs (no app-layer proxy).

## Depended on by

Nothing — it's the leaf of the dependency graph, served to end users.

## Structure

- `src/main.tsx` — route table (`react-router-dom`), route-level code splitting.
- `src/yjs/` — `room.ts` (connection setup), `objects.ts` (canvas object CRUD +
  grouping + z-order), `comments.ts` (comment threads), `hooks.ts` (React bindings for
  the Yjs document and awareness).
- `src/canvas/` — `CanvasStage.tsx` (the Konva stage: tool handling, gestures,
  selection, transform), `CanvasObject.tsx` (per-object rendering, memoized by value),
  `geometry.ts`, `CursorsLayer.tsx`, `PeerSelectionsLayer.tsx`, `TextEditOverlay.tsx`.
- `src/physics/engine.ts` — client-side Matter.js simulation, ownership handoff, dead
  reckoning for peer-simulated objects.
- `src/store.ts` — Zustand UI state (read one field at a time — see the file's own
  comment on why whole-store destructuring was a performance bug here).
- `src/components/` — toolbar, layers panel, style panel, top bar, minimap, dialogs,
  comments panel, etc.
- `src/pages/` — Landing, Room, Login, Register, Dashboard, ProjectPage, Settings,
  Tutorials.
- `src/export/` — `exporters.ts` (PNG/SVG/JSON), `replayRecorder.ts` (deterministic
  WebM capture of a replay).
- `src/lib/` — `api.ts` (REST client), `session.ts` (token storage/refresh),
  `media.ts` (upload pipeline), `theme.ts`, `shortcuts.ts`.
- `scripts/` — Playwright drills that exercise the live stack (see
  [docs/SYSTEM.md](../../docs/SYSTEM.md)).
