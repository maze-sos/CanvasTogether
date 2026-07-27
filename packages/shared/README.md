# @rcic/shared

Zod schemas, TypeScript types, and small pure helper functions shared by every app in
the monorepo — the one package with no Node-only or DOM-only dependency, since it has
to build for both a browser bundle (`apps/web`) and CommonJS Node services
(`apps/api`, `apps/sync`).

## Run in isolation

```bash
pnpm --filter @rcic/shared run test
```

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/shared run build` | `tsc` → `dist/` (CommonJS) |
| `pnpm --filter @rcic/shared run typecheck` | `tsc --noEmit` |
| `pnpm --filter @rcic/shared run test` | Vitest — `index.test.ts` covers the pure helpers (`textDiff`, `roleAtLeast`, `canEdit`, `validateUpload`) |

## Depends on

- `zod` — its only runtime dependency.

## Depended on by

- `apps/api`, `apps/sync`, `apps/worker` — import the built CommonJS `dist/` like any
  other workspace package.
- `apps/web` — imports the **TypeScript source directly** (`src/index.ts`), not
  `dist/`, via an alias in [apps/web/vite.config.ts](../../apps/web/vite.config.ts).
  This is not a build inconsistency to "fix" — Rollup's CJS named-export detection
  trips on the compiled CommonJS output, and aliasing to source is the working
  resolution. Any change here must stay valid TypeScript importable both ways.

## What's in here

- **Limits** (`LIMITS`) — object/connection caps per room, upload size caps, history
  page size. Enforced server-side; mirrored here purely so client-side UX (soft caps,
  toasts) matches without duplicating the numbers.
- **Auth schemas/types** — username/email/password validation, `AuthUser`,
  `AuthResponse`.
- **Project/access types** — `ProjectRole`, `AccessLevel`, `roleAtLeast`, `canEdit` —
  the primitives every permission check in `apps/api` and `apps/sync` is built from
  (see [docs/LOGIC.md](../../docs/LOGIC.md#access-control-a-single-set-of-rules-checked-twice)).
- **Canvas object model** (`BaseObject`, `ObjectType`, `ShapeKind`, `OBJECT_DEFAULTS`,
  `defaultObjectName`) — the single flat shape every canvas object (shape, text,
  sticky, image, audio, group, section) is stored and read as. See
  [docs/LOGIC.md](../../docs/LOGIC.md#canvasobj--baseobject).
- **Awareness types** (`AwarenessState`, `PhysicsDelta`, `TransformDelta`) — the
  ephemeral, never-persisted state shape gossiped over Yjs awareness.
- **Upload validation** (`validateUpload`, MIME allowlists) — checked before a
  presigned URL is ever issued.
- **`textDiff`** — minimal prefix/suffix diff turning a full textarea value into a
  granular Yjs `Y.Text` insert/delete, so concurrent text edits merge character-by-
  character instead of last-writer-wins on the whole string.
