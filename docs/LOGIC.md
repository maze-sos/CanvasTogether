# Logic

The domain model and the non-obvious algorithms behind it — the "why" a new engineer
would otherwise have to reconstruct by reading code cold. For the system's shape, see
[ARCHITECTURE.md](../ARCHITECTURE.md); for what's user-facing, see [FEATURES.md](FEATURES.md).

## Core domain concepts

### Room / File

A `Room` row (schema comment explains the naming: `slug` is both the Yjs document
name and the `/f/:slug` URL, so renaming the model would churn every app for no
behavioural gain — the *product* calls it a "file"). A room optionally belongs to a
`Project`; one created before projects existed (or from the landing page) has
`projectId: null` and is a **legacy canvas** — reachable by slug alone, editable by
anyone signed in who has the link, manageable only by its creator. This is the
non-breaking migration path from the pre-projects version of the product, not a bug.

### Project, ProjectMember, role

`ProjectMember.role` is one of `"viewer" | "editor" | "owner"`, ordered weakest to
strongest (`PROJECT_ROLES` in `packages/shared`). `roleAtLeast(role, minimum)` is a
plain array-index comparison — the single primitive every permission check in the
system is built from. The owner is *also* a `ProjectMember` row (role `"owner"`), not
a separate `Project.ownerId`-only concept with a special case in every check.

### ShareLink

A capability token independent of project membership: `token` (opaque, random),
`permission` (`"view" | "edit"`), `revokedAt`. Anyone holding an unrevoked link's token
gets that permission on that one room — it's how someone who isn't a project member
gets in at all, and it can be revoked without touching the project itself.

### AccessLevel

`ProjectRole | "none"` — the resolved answer to "what can this caller do with this
room," folding together project membership, share-link permission, and the
legacy-room special case into one value. `canEdit(access)` is `access !== "none" &&
roleAtLeast(access, "editor")`.

### CanvasObj / BaseObject

Every shape, sticky note, text box, image, audio card, group, and section is the same
underlying record shape (`BaseObject` in `packages/shared`), stored as a `Y.Map` under
a string id in the document's top-level `objects` map. A `type` field
(`shape | text | sticky | image | audio | group | section`) and, for shapes, a `shape`
field (`rect | ellipse | triangle | line | arrow | polygon | star`) select which
subset of the ~40 fields are meaningful. Every field has a default
(`OBJECT_DEFAULTS`), and reading an object (`readObject` in `apps/web/src/yjs/objects.ts`)
falls back to that default for any key that's absent — a document written before a
field existed (e.g., an old room predating `cornerRadius`) loads correctly instead of
surfacing `undefined`.

This "one flat shape for everything" design, not a discriminated-union-of-classes
model, is what makes `updateObject`/`updateMany` a single generic function regardless
of object type, and is the same reason groups and sections can't hold real children
(see below).

### Group

A `group` is a `CanvasObj` with `type: "group"` that has **no geometry of its own** —
its `x/y/w/h` are just leftover `OBJECT_DEFAULTS` filler, never read. Membership is a
`groupId` scalar on each member, not a children array on the group. This is
deliberate: two people grouping overlapping selections concurrently only ever race on
a per-member last-write-wins scalar field, never on a shared array both are trying to
mutate. `expandSelection` (apps/web/src/yjs/objects.ts) is what makes a group behave
like a unit — selecting any member expands the selection to the whole group, and
selecting a group expands to its members (since the group itself draws nothing).

### Section

A `section` is a lightweight visual frame: dropping an object's center inside a
section's bounds sets that object's `sectionId`, and dragging or resizing the section
carries its contents along. Unlike groups, sections are computed continuously from
geometry (`computeSectionPatches` in `apps/web/src/canvas/CanvasStage.tsx`), not
maintained as an explicit membership action — an object joins or leaves a section
purely by its center crossing the section's edge, whether that's because the object
moved or the section did.

### Comment thread

A `Comment` (`apps/web/src/yjs/comments.ts`) lives in its own top-level `comments`
Y.Map, sibling to `objects` — same document, same persistence/replication, no extra
plumbing. `parentId` distinguishes a thread-starting comment (`""`) from a reply
(the root's id); deleting a root takes its replies with it rather than leaving orphaned
replies pointing at nothing. `mentions` is a plain array of tagged user ids, checked
client-side to fire a toast notification when a new comment mentions the current user
(no server-side notification delivery exists).

### Awareness state

Ephemeral, per-connection, never persisted or logged: `AwarenessState` in
`packages/shared` — cursor position, viewport bounds, in-flight physics deltas
(`phys`), in-flight transform geometry (`xf`), current selection, and an optional
"thought" (a short floating note). This is Yjs's built-in awareness protocol, not a
custom channel — it rides the same WebSocket connection but is explicitly excluded
from `UpdateLog`.

## Key algorithms

### Access control: a single set of rules, checked twice

`AccessService.fileAccess` (apps/api) and `resolveAccess` (apps/sync/src/permissions.ts)
implement the *same* three-way resolution independently:

1. If the room has no project (`projectId === null`), access is `"editor"` for anyone
   — the slug itself is the capability (the legacy-room path).
2. Otherwise, if the caller is a `ProjectMember`, their role *is* their access level.
3. Otherwise, if a share token was presented and it resolves to an unrevoked
   `ShareLink` on this room, the link's permission (`view`/`edit`) maps to
   `viewer`/`editor`.
4. Otherwise, `"none"`.

Both implementations exist because a single shared implementation used across a REST
service and a WebSocket server would need to be either purely synchronous logic (fine)
or would tempt one side into trusting the other's decision (the actual risk this
duplication avoids). The sync side caches results for 30 seconds (`resolveAccess`'s
`CACHE_TTL_MS`) since it sits on the connect hot path; the trade-off is a revoked link
can take up to 30s plus a reconnect to actually bite.

**Viewer enforcement is server-side, not just hidden UI.** When `onAuthenticate`
resolves `access === "viewer"`, it sets `connection.readOnly = true` on the Hocuspocus
connection — Hocuspocus itself then refuses that connection's document updates. This
was specifically verified (`permissions-drill.ts`) by writing from a view-link client
and asserting nothing propagates, not by inspecting the client code.

### Refresh-token rotation with reuse detection

Each refresh token's JWT payload carries a `jti` that is also the primary key of a
`RefreshToken` row storing only a SHA-256 hash of the token (never the token itself).
Refreshing:

1. Verifies the JWT signature and shape.
2. Looks up the `RefreshToken` row by `jti`, confirms the presented token's hash
   matches, confirms it isn't already `revokedAt`, confirms it isn't expired.
3. If the row is **already revoked**, this token has been spent before —
   `revokeAllSessions(userId)` fires, killing every refresh token for that user, and
   the caller is told to sign in again. The reasoning: the legitimate holder and an
   attacker cannot both possess an unspent token, so a second presentation of a spent
   one means it leaked.
4. Otherwise, a new session is issued and the old row is atomically marked revoked
   with `replacedById` pointing at the new one (`updateMany` with a `revokedAt: null`
   guard, so a race between two concurrent refresh calls with the same token can only
   let one through — the loser's freshly-issued session is torn back down).

### Idempotent room creation

`RoomsController.create` accepts an `Idempotency-Key` header. The first request with a
given key claims a Redis key set to the sentinel `"pending"`; a concurrent request
with the same key sees `"pending"` and polls (`awaitPending`, up to 5s) rather than
proceeding to create its own room — proceeding is exactly the duplicate this guards
against. If the poll times out, the caller gets a 409 asking it to retry, never a
silent duplicate. If Redis itself is unavailable, the endpoint degrades to "no
dedup" (logged) rather than refusing to create rooms.

### Snapshot compaction (`apps/worker/src/compact.ts`)

Folds `UpdateLog` rows into `DocSnapshot` so a cold room load is one row read instead
of a full replay, without ever deleting log history. Two correctness properties:

- **Incremental**: `CompactionState.lastAppliedLogId` is a per-room high-water mark.
  `planCompaction` compares log **ids** (monotonic, Postgres-assigned), not timestamps
  — an earlier version compared `DocSnapshot.updatedAt` against `UpdateLog.createdAt`,
  which belong to different processes' clocks, and a log entry that was *buffered*
  before being flushed keeps its original timestamp, so a room needing compaction
  could be wrongly skipped.
- **Never clobbers a fresher snapshot**: `apps/sync` also writes `DocSnapshot`
  (debounced, from the live in-memory document) independently of this job. The
  compaction job reads a snapshot, spends time merging log rows into it, then writes —
  during that window, sync's own write could land first. The write is therefore
  conditional (`updateMany` where `updatedAt` still equals what was read); losing the
  race is always safe, because sync's snapshot is the full live document and is by
  definition a superset of what the job just built from a stale base.

Merging itself (`mergeUpdates`) is just applying a base snapshot plus a batch of Yjs
updates to a scratch `Y.Doc` and re-encoding — safe to re-run because CRDT updates are
idempotent and commutative, which is also what makes the high-water-mark approach safe
even if a log id were somehow processed twice.

### Update-log write path (durability without blocking sync)

`UpdateLogWriter` (apps/sync/src/log-writer.ts) is one queue drained by one loop —
deliberately **not** a fast path that writes directly to Postgres when the queue is
empty (an earlier version did this, and a write that failed while a later one
succeeded would invert replay order, since replay depends on ascending autoincrement
ids matching real edit order). On a batch failure, it falls back to inserting that
batch's rows one at a time to isolate which specific row is bad — a `PERMANENT_PRISMA_CODES`
set (constraint violations, oversized values) decides whether a failing row is
abandoned after 3 attempts or retried; an unclassified error retries indefinitely
*until the queue is full*, at which point even an unknown-cause failure gets a bounded
number of retries (`maxStuckAttempts`, default 20) so one poisoned row can't block
history forever once there's real backpressure.

### Physics ownership and dead reckoning (`apps/web/src/physics/engine.ts`)

Physics bodies are simulated locally by whoever last grabbed or threw them ("owner");
that client broadcasts in-flight position/velocity over awareness (~20Hz effective,
throttled to at most every 50ms). Everyone else renders the object via **dead
reckoning**: extrapolate along the last known velocity for the time elapsed since that
sample arrived (capped at ~250ms of extrapolation), then ease the rendered position
toward that target (`0.35` lerp factor) rather than jumping straight to each new
sample — smoothing over the gap between a 20Hz network update and a 60fps render
loop. A position error over 400px snaps instead of easing (treated as a new grab, not
a network hiccup). If an owner disconnects mid-flight, the **lowest surviving Yjs
client ID** among currently-connected peers adopts the object rather than leaving it
frozen. Only the *resting* position (`Matter.Body` going to sleep) is ever committed
to the Yjs document — everything in flight is awareness-only, so throwing an object
across the canvas doesn't write to the append-only log dozens of times.

### In-flight resize/rotate: awareness, not the document

Resize/rotate geometry streams over awareness at 60Hz during the gesture
(`onTransformPreview` in CanvasStage), with a single authoritative Yjs write on
release. This is a hard constraint, not a style choice: the Konva `Group` node being
transformed has no intrinsic width/height of its own (its children do), while the
Transformer's resize handles drive the Group's `scaleX`/`scaleY`. Writing width to the
document mid-gesture would mean folding the handle's scale into the children's
geometry every frame, which then feeds back into the handle's own math — the two
would fight each other. One clean write on release avoids that entirely.

## State machines

### Asset lifecycle

```
(presign) → pending → (client PUTs to bucket, then POSTs /uploads/complete,
                        which HEADs the bucket to confirm) → ready
pending → (worker GC, >24h old) → object HEAD'd:
    exists  → ready  (confirm call was lost, but the upload succeeded — kept)
    missing → row deleted (nothing was ever actually uploaded)
```

The `Asset` row is created **before** the presigned URL is handed out (not after),
specifically so a client crash between presign and upload never leaves an orphaned
object in the bucket with no tracking row — worst case is a `pending` row the GC job
reconciles a day later.

### RefreshToken lifecycle

```
issued (login/register/guest) → [used to refresh] → revoked, replacedById → new token issued
                              → [reuse of an already-revoked token] → entire family revoked
                              → [expiresAt passed] → rejected on next use
                              → [logout] → revoked directly
                              → [password change] → every token for that user revoked
```

### Room access resolution (per request/connection, not stored)

Computed fresh (or from the sync-side 30s cache) on every REST call and every
WebSocket handshake — there's no persisted "current access level," only the inputs
(`ProjectMember` rows, `ShareLink` rows, `Room.projectId`) that `AccessService`/
`resolveAccess` fold into one of `owner | editor | viewer | none` each time.

## Edge cases the code explicitly handles

- **A JWT whose subject (user) no longer exists.** `apps/sync`'s `knownUsers` TTL
  cache checks the user still exists before treating a connection as authenticated —
  without this, a stale token could produce `UpdateLog` rows with an `actorId`
  pointing at nothing, which the log writer would then fail to insert (FK violation)
  forever, wedging the whole write queue behind one poisoned row. `apps/api`'s
  `rejectUnknownActor` handles the equivalent case on the REST side: a Prisma `P2003`
  on a write keyed by the verified JWT's subject becomes a 401 ("sign in again"), not
  a 500, because the credential is stale, not the server broken.
- **Concurrent room creation with the same idempotency key.** Handled by the
  Redis "pending" sentinel + poll described above, rather than the naive
  check-then-create race that lets both requests through.
- **Duplicating a grouped object.** `duplicateObjects` remaps each source group to a
  *new* group id for the duplicated set, rather than silently adding the copies to the
  original group — copying a grouped object should not entangle it with objects it
  wasn't dragged along with.
- **Deleting a group vs. deleting its members.** `withGroupsResolved` expands a
  selection so deleting a group takes its members with it, and deleting the last
  member of a group prunes the now-empty group — a group is never left dangling with
  zero members.
- **Resizing/dragging a section across an object's boundary.** `computeSectionPatches`
  recomputes membership for *every* object (not just the ones being dragged) when a
  section itself is resized, since a section growing or shrinking can pull in or drop
  any object on the canvas, not only the ones involved in the current gesture.
- **A `beforeHandleMessage` object-cap backstop.** Well-behaved clients stop creating
  objects at `MAX_OBJECTS_PER_ROOM` client-side; `apps/sync` additionally throws (and
  drops the connection) if a document's object map somehow exceeds the cap by more
  than a 100-object slack, catching a client that bypasses its own limit. This check
  is throttled to once per second per document specifically so it doesn't have to walk
  the whole objects map on every cursor movement.
- **A per-room connection cap under concurrent connect races.** `PendingConnections`
  tracks sockets between "authenticating" and "registered on the document," because
  Hocuspocus's own `onAuthenticate` → connected sequence otherwise lets N simultaneous
  connection attempts all read the same under-cap `getConnectionsCount()` and all
  succeed — the reservation closes that time-of-check/time-of-use gap.
- **BigInt history cursors from unvalidated query params.** `RoomsService.history`
  explicitly regex-validates a `cursor` string before calling `BigInt()` on it, because
  the global `ValidationPipe` never sees query params without a DTO, and `BigInt()`'s
  own parsing is lax enough to accept whitespace and negative numbers that would
  otherwise produce a confusing downstream error instead of a clean 400.
