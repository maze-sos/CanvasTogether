# Features

The product surface as it actually behaves in the code today — not the original plan,
not the backlog. Maturity is called out explicitly rather than rounded up; where a
claim couldn't be verified without running the app, it says so. For how these are
implemented, see [LOGIC.md](LOGIC.md) (domain logic) and [ARCHITECTURE.md](../ARCHITECTURE.md)
(system shape).

Maturity key: **Solid** (implemented, has server-side enforcement where it matters,
exercised by a verification script or clearly complete in code) · **Partial** (works
but has a known gap) · **Rough** (present but limited/unverified).

## Accounts and access

### Guest sign-in — Solid
Pick a name, no email/password, and you're in (`POST /auth/guest`,
`UsernameModal`). Gets a full session (access + refresh tokens) like a registered
account; the only difference is `isGuest: true` on the user row.

### Email/password registration and login — Solid
Standard email+password (bcrypt, 11 rounds). Registering while signed in as a guest
**upgrades that account in place** rather than creating a second identity — the
guest's existing rooms and uploads carry over because they're still the same user row.

### Session refresh — Solid
1-hour access tokens, 30-day refresh tokens, silent rotation (the client refreshes
proactively before expiry). Refresh tokens are rotating with reuse detection: a
second use of an already-spent token revokes every token for that user. Changing your
password also revokes every other session immediately.

### Projects and roles — Solid
Create a project, invite people by email at `viewer` or `editor` (the inviter must
already be `owner`), rename/delete the project. Deleting a project detaches its files
rather than destroying them (`Room.projectId` → `null`) — they reappear as "loose
canvases" for their original creator.

**Gap, stated in the UI itself:** there is no invite email — the person being added
must already have a CanvasTogether account, or the `addMember` call fails with a
clear "no account uses that email yet" error.

### Share links — Solid
Per-file `view` or `edit` links, independent of project membership, revocable at any
time. Revocation is enforced server-side at the WebSocket layer (a revoked link's
holder is refused on reconnect), not just hidden from the UI —
verified by `permissions-drill.ts`.

### Legacy canvases — Solid
Rooms created before projects existed (or via the landing page's "Start a canvas" with
no project selected) keep working indefinitely, editable by anyone with the link,
manageable from the dashboard by their original creator, and can be "adopted" into a
project later.

## The canvas

### Real-time collaborative editing — Solid
Yjs CRDT sync over Hocuspocus WebSockets. Multiple people edit concurrently with no
lock-step turn-taking and no manual conflict resolution; changes merge automatically
even across a temporary disconnect. This is the foundation the rest of the canvas
feature list sits on.

### Object types — Solid
Shapes (rectangle, ellipse, triangle, line, arrow, polygon, star — each with fill,
stroke, stroke width, dash style, corner radius, shadow), text, sticky notes, images,
audio (voice note) cards, groups, and sections (visual containers). All share one
underlying data shape (see LOGIC.md).

### Connectors — Solid
A line whose two ends are attached to two other objects instead of fixed points; it
re-routes live as either endpoint moves — including mid-gesture during someone else's
drag/resize, not just after they finish (it reads the same in-flight awareness data
the object itself is rendered from).

### Multi-select, transform, alignment — Solid
Marquee-drag selection, a resize/rotate transformer (with a distinct rotate-handle
icon, not just another anchor dot), 6-way alignment (left/center/right/top/middle/
bottom) across a multi-object selection, corner-radius drag handle on rectangles and
stickies, keyboard nudge (arrow keys, Shift for a larger step).

### Grouping — Solid
Ctrl+G groups a selection; Ctrl+Shift+G ungroups. Selecting any member selects the
whole group; a group has no geometry of its own (see LOGIC.md for why that's
deliberate). Duplicating a grouped object creates a new, independent group rather than
adding the copy to the original.

### Sections — Solid
A container that visually frames whatever objects are dropped inside it and carries
them along when dragged or resized — computed purely from geometry (an object's center
inside the section's bounds), not an explicit "add to section" action.

### Layers panel — Solid
Figma-style tray: rename (double-click), hide/lock (both enforced — a locked object
truly can't be picked, dragged, or transformed; a hidden one truly doesn't render),
drag-to-reorder (rewrites z-order), group/ungroup, front-to-back ordering matching
visual stacking.

### Style panel — Solid
Per-selection controls that appear based on what's selected: fill/stroke swatches,
stroke width and dash style, corner radius, drop shadow (color + blur), text
formatting (font family, bold/italic/underline, alignment, size), image tools (replace,
crop via a numeric-input modal, brightness/contrast/grayscale, aspect-ratio lock),
opacity, physics toggle, and 6-way alignment for 2+ selected objects.

### Physics — Solid, with an explicit design constraint
Throw an object (grab and release with velocity from recent pointer samples); it
collides with other physics-enabled objects, decelerates, and comes to rest — landing
in the same place on every connected screen. An attract/repel "force" tool pulls or
pushes nearby physics objects toward the pointer. Client-simulated: whoever last threw
an object owns its simulation and broadcasts in-flight state; peers render it via dead
reckoning (extrapolation + easing, not raw network samples — see LOGIC.md). Only the
resting position is ever written to the persisted document.

### Undo/redo — Solid
Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z), scoped to **your own** edits via a tracked-origin
`Y.UndoManager` — you cannot accidentally undo someone else's change, by design.

### Comments — Solid
Pin a threaded comment anywhere on the canvas (comment tool, click to place),
reply, @-mention other people currently connected or listed as project members
(mentions fire a toast when the mentioned person is present), resolve/reopen a
thread. Comments live in the same Yjs document as canvas objects (a sibling
`comments` map), so they get the same persistence and replication for free.
**Gap:** unlike canvas objects, comments have no server-side cap enforcement — only a
client-side soft limit (1000/room) — so a client that bypasses it could grow a room's
comment data unbounded.

### Thoughts — Solid
A short (140-char), auto-fading ephemeral note that appears near your cursor for
about a minute, then disappears — never written to the document or the audit log,
purely an awareness broadcast. Distinct from comments: transient conversational color,
not a persistent record.

### Presence — Solid
Live labeled cursors with a short fading trail, each connected user's viewport shown
as a rectangle on the minimap, peer selection outlines (in that person's color,
including a single outline around a whole group rather than one box per member), an
avatar row with a "Follow" action that rides someone's viewport in real time and a
"Locate" action that jumps to it once.

### Minimap / radar — Solid
Live thumbnail of the whole board plus every connected user's viewport and cursor
position; click anywhere on it to jump your own viewport there.

### Infinite canvas / performance — Solid
Smooth wheel/pinch zoom and pan; viewport culling renders only on-screen objects (plus
whatever's selected or physics-active, so nothing pops during an interaction). A
seeded 150-object room (`/f/perf-150`) exists specifically to demonstrate this holds up
past a "few dozen sticky notes" scale.

### Offline support — Solid
`y-indexeddb` persists the document locally; you can keep editing with no network,
and changes merge automatically on reconnect with no manual conflict resolution. The
status pill in the top bar reflects this (`Live` / `Connecting…` / `Offline — saved
locally`).

### Time travel / session replay — Solid
Scrub a slider across the room's entire append-only edit history from its first
change, or press play to watch it build. Read-only — replay never touches the live
document (it rebuilds a scratch `Y.Doc` from paginated history). Can additionally be
recorded and downloaded as a WebM video (deterministic frame-by-frame composite of the
Konva stage, not wall-clock screen capture, so a long session doesn't yield an hour of
video) — verified as a genuinely non-empty video file by `replay-recording-check.ts`.

### Export — Solid
PNG (rasterized via an offscreen Konva stage sized to content bounds), SVG (a
hand-written parallel serializer — not a DOM/canvas snapshot — with images inlined as
data URIs so the file opens standalone offline, and text wrapped using real canvas
font metrics so line breaks match what's on screen), and JSON (the raw object array,
versioned). All three cover the whole canvas, trimmed to actual content, not the
current viewport.

### Voice notes — Solid
Record directly from the toolbar (browser mic permission), uploads on stop, lands as
a playable card with a scrubbable progress bar and time display driven by direct
Konva node mutation (not React re-renders, since playback fires ~4 updates/sec).
Playback is local-only by design — it plays in your own browser, not broadcast to
peers.

### Images — Solid
Drag-and-drop onto the canvas or use the toolbar button; large photos are downscaled
client-side (max 2048px, re-encoded to WebP) before upload so a 12MP photo doesn't
tank render performance. Supports crop (numeric modal), replace-in-place (keeps
position/size), brightness/contrast/grayscale adjustment (Konva filters, only
rasterized when an adjustment is actually non-default, and paused during drag so the
gesture doesn't stall on re-filtering every frame), and aspect-ratio lock.

## Account surfaces

### Dashboard — Solid
Lists your projects (with file/member counts and your role) and any legacy canvases;
create a project inline.

### Project page — Solid
File list with per-file share/delete, member management dialog (add by email at a
role, change role, remove), file creation.

### Settings — Solid
Profile (display name, cursor color), password change (explicitly tells you it signs
out every other device), theme preference, sign-out (revokes the refresh token
server-side, not just client-side).

### Theming — Solid
Site/dashboard/auth pages follow a saved preference or the OS `prefers-color-scheme`,
applied pre-paint (inline script) to avoid a flash of the wrong theme. The canvas
workspace itself is **pinned dark unconditionally** while mounted — a deliberate
decision (the artwork should be the brightest thing on screen), including its logo
following the app's *resolved* theme rather than the OS setting (an earlier attempt at
OS-following was screenshotted, found unreadable, and corrected).

### Onboarding — Solid
A four-step first-run coach-mark tour (skippable, shown once, tracked via
localStorage) pointing at real UI elements rather than describing them abstractly; a
full keyboard-shortcut reference sheet (`?` to open) shared with a public
`/tutorials` page.

## Platform / operational features

### Health checks — Solid
Three-tier per service (`/health/live`, `/health/ready`, `/health`) so an orchestrator
can distinguish "process alive" from "should receive traffic" from "human-readable
status of every dependency." Documented in detail in
[SYSTEM.md](SYSTEM.md#failure-mode-summary).

### Rate limiting — Solid
Redis-backed, shared across horizontally-scaled API instances, fails open on Redis
outage rather than blocking the product.

### Asset garbage collection — Solid
Hourly worker job removes upload rows whose presigned URL was never used (checking the
bucket first, so a lost confirmation call never deletes something that actually
uploaded).

### Error tracking (Sentry) — Partial / optional
Fully wired in code for all three Node services, correctly ordered so instrumentation
actually takes effect — but inert unless `SENTRY_DSN` is configured. In the default
local setup it's unset, so this is unverified in practice beyond the code path itself.

### CI — Solid
Lint, build (incl. typecheck), Postgres migration, and the full test suite run
against real Postgres/Redis/MinIO service containers on every push/PR — not mocked
infrastructure.

### CD (Railway/Vercel deploy) — Rough / unverified
The GitHub Actions job exists and is correctly gated on `RAILWAY_TOKEN`/`VERCEL_TOKEN`
secrets (with a fixed job-vs-step-level `env:` scoping bug noted in the workflow's own
comment), but **no actual deployment has been run from this repository** as of this
writing. The Dockerfiles have been verified to build and run correctly in
containers locally; the Railway/Vercel platform integration itself is unverified.

### Notifications — Rough
The only "notification" in the system is a client-side toast when a currently-open
comment thread mentions you, computed from the live Yjs document — there is no
project-invite email, no push notification, and no notification history.
