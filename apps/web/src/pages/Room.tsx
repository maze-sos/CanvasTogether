import type Konva from "konva";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useParams, useSearchParams } from "react-router-dom";
import type { RoomResponse, ViewportBounds } from "@rcic/shared";
import { canEdit } from "@rcic/shared";
import { CanvasStage } from "../canvas/CanvasStage";
import { contentBounds, inflate } from "../canvas/geometry";
import { TextEditOverlay } from "../canvas/TextEditOverlay";
import { CoachMarks, hasSeenCoachMarks } from "../components/CoachMarks";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { LayersPanel } from "../components/LayersPanel";
import { Minimap } from "../components/Minimap";
import { ShortcutSheet } from "../components/ShortcutSheet";
import { StylePanel } from "../components/StylePanel";
import { Toaster } from "../components/Toaster";
import { Toolbar } from "../components/Toolbar";
import { ThoughtComposer } from "../components/ThoughtComposer";
import { CommentsPanel } from "../components/CommentsPanel";
import { TopBar } from "../components/TopBar";
import { UsernameModal } from "../components/UsernameModal";
import { ZoomControls } from "../components/ZoomControls";
import { api } from "../lib/api";
import { uploadImageFile } from "../lib/media";
import { getUser, hasSession } from "../lib/session";

import { PhysicsController } from "../physics/engine";
import { toWorld, useStore, visibleWorldBounds } from "../store";
import {
  useAwarenessField,
  useLocalState,
  useObjects,
  usePeers,
} from "../yjs/hooks";
import { useComments } from "../yjs/comments";
import {
  createObject,
  deleteObjects,
  duplicateObjects,
  groupObjects,
  ungroupObjects,
  updateMany,
  updateObject,
  withGroupsResolved,
} from "../yjs/objects";
import { connectRoom, type RoomConnection } from "../yjs/room";
import { rememberRoom } from "./Landing";

// Loaded on demand — the replay UI isn't part of the room's critical path.
const TimeTravel = lazy(() =>
  import("../components/TimeTravel").then((m) => ({ default: m.TimeTravel })),
);

export function Room() {
  const { slug = "" } = useParams();
  const [params] = useSearchParams();
  // Capability token for people who reached this file through a share link
  // rather than project membership.
  const shareToken = params.get("share") ?? undefined;
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [room, setRoom] = useState<RoomResponse | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [conn, setConn] = useState<RoomConnection | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showCoach, setShowCoach] = useState(false);
  const nodeRefs = useRef(new Map<string, Konva.Node>());
  const stageRef = useRef<Konva.Stage>(null);

  const viewport = useStore((s) => s.viewport);
  const selection = useStore((s) => s.selection);
  const editingId = useStore((s) => s.editingId);
  const replayOpen = useStore((s) => s.replayOpen);
  const followClientId = useStore((s) => s.followClientId);
  const synced = useStore((s) => s.synced);
  const setViewport = useStore((s) => s.setViewport);
  const setSelection = useStore((s) => s.setSelection);
  const setEditingId = useStore((s) => s.setEditingId);
  const setConnState = useStore((s) => s.setConn);
  const setSynced = useStore((s) => s.setSynced);
  const setFollow = useStore((s) => s.setFollow);
  const setPhysicsOverrides = useStore((s) => s.setPhysicsOverrides);
  const showToast = useStore((s) => s.showToast);

  // Until the server tells us otherwise, assume we may edit: the canvas mounts
  // before the room lookup resolves, and flipping controls off then on again is
  // worse than the brief optimism. The server is the actual gate.
  const mayEdit = room ? canEdit(room.access ?? "editor") : true;

  // The workspace owns the whole viewport and always runs dark: the canvas is
  // fixed-position, so the page behind it must not scroll, and light chrome
  // around a light board erases the boundary between the two.
  useEffect(() => {
    document.body.dataset.locked = "true";
    return () => {
      delete document.body.dataset.locked;
    };
  }, []);

  // --- session gate ------------------------------------------------------
  useEffect(() => {
    void hasSession().then(setAuthed);
  }, []);

  // --- room lookup -------------------------------------------------------
  useEffect(() => {
    if (!authed) return;
    api
      .getRoom(slug, shareToken)
      .then((r) => {
        setRoom(r);
        rememberRoom(r.slug, r.name);
        document.title = `${r.name} — CanvasTogether`;
      })
      .catch((err) => setRoomError((err as Error).message));
  }, [authed, slug, shareToken]);

  // --- Yjs connection ----------------------------------------------------
  useEffect(() => {
    if (!room) return;
    const c = connectRoom(room.slug, {
      onStatus: (s) =>
        setConnState(s === "connected" ? "connected" : "offline"),
      onSynced: () => setSynced(true),
      shareToken,
    });
    setConn(c);
    return () => {
      c.destroy();
      setConn(null);
      setConnState("connecting");
      setSynced(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.slug, shareToken]);

  const objects = useObjects(conn?.objects ?? null);
  const comments = useComments(conn?.comments ?? null);
  const peers = usePeers(conn);
  const localState = useLocalState(conn);

  // First visit only, and only once the canvas chrome exists to point at.
  useEffect(() => {
    if (!conn || hasSeenCoachMarks()) return;
    const t = setTimeout(() => setShowCoach(true), 900);
    return () => clearTimeout(t);
  }, [conn]);

  // First load: fit the viewport to existing content instead of opening at 0,0.
  const fitted = useRef(false);
  useEffect(() => {
    fitted.current = false;
  }, [slug]);
  useEffect(() => {
    if (fitted.current || objects.length === 0) return;
    fitted.current = true;
    const b = inflate(contentBounds(objects)!, 80);
    const scale = Math.min(
      1.1,
      Math.max(
        0.05,
        Math.min(window.innerWidth / b.w, (window.innerHeight - 60) / b.h),
      ),
    );
    setViewport({
      x: window.innerWidth / 2 - (b.x + b.w / 2) * scale,
      y: (window.innerHeight + 52) / 2 - (b.y + b.h / 2) * scale,
      scale,
    });
  }, [objects, setViewport]);

  // --- physics -----------------------------------------------------------
  const physics = useMemo(() => {
    if (!conn) return null;
    return new PhysicsController({
      setOverrides: (o) => setPhysicsOverrides(o),
      broadcast: (deltas) => conn.provider.setAwarenessField("phys", deltas),
      commit: (id, patch) => updateObject(conn.doc, conn.objects, id, patch),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn]);

  useEffect(() => () => physics?.destroy(), [physics]);

  useEffect(() => {
    if (physics && conn?.provider.awareness) {
      physics.setClientId(conn.provider.awareness.clientID);
    }
  }, [physics, conn]);

  useEffect(() => {
    physics?.syncObjects(objects);
  }, [physics, objects]);

  useEffect(() => {
    physics?.updatePeers(
      peers.map((p) => ({ clientId: p.clientId, deltas: p.phys ?? {} })),
    );
  }, [physics, peers]);

  // --- awareness broadcasting -------------------------------------------
  const sendCursor = useAwarenessField(conn, "cursor", 60);
  const sendViewport = useAwarenessField(conn, "viewport", 10);
  // In-flight drag/resize/rotate. 60Hz matches cursors: fast enough that a
  // quick gesture doesn't visibly outrun the pointer that's driving it, and
  // it never touches the document.
  const sendTransform = useAwarenessField(conn, "xf", 60);
  const sendSelection = useAwarenessField(conn, "selection", 10);
  // One-shot per post, not a stream — the throttle just guards against spam-clicking Enter.
  const sendThought = useAwarenessField(conn, "thought", 2);

  useEffect(() => {
    const b: ViewportBounds = visibleWorldBounds(
      viewport,
      window.innerWidth,
      window.innerHeight,
    );
    sendViewport(b);
  }, [viewport, sendViewport]);

  // Let peers see what this client has selected, so an impending change is
  // visible before it happens rather than after.
  useEffect(() => {
    sendSelection(selection);
  }, [selection, sendSelection]);

  // --- follow mode -------------------------------------------------------
  useEffect(() => {
    if (followClientId === null) return;
    const peer = peers.find((p) => p.clientId === followClientId);
    if (!peer?.viewport) return;
    const cx = peer.viewport.x + peer.viewport.w / 2;
    const cy = peer.viewport.y + peer.viewport.h / 2;
    const scale = useStore.getState().viewport.scale;
    setViewport({
      x: window.innerWidth / 2 - cx * scale,
      y: window.innerHeight / 2 - cy * scale,
      scale,
    });
  }, [peers, followClientId, setViewport]);

  // --- keyboard shortcuts ------------------------------------------------
  useEffect(() => {
    if (!conn) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("textarea,input")) return;
      const sel = useStore.getState().selection;
      const mod = e.ctrlKey || e.metaKey;

      // "?" opens the keyboard reference from anywhere on the canvas.
      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        e.preventDefault();
        setShowShortcuts((s) => !s);
        return;
      }

      // Viewers keep navigation (Escape, tools that only change local state)
      // but every mutating shortcut is inert. The server refuses their writes
      // regardless — this just avoids the confusing no-op.
      if (!mayEdit) {
        if (e.key === "Escape") {
          setSelection([]);
          setEditingId(null);
          setFollow(null);
        }
        return;
      }

      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) conn.undo.redo();
        else conn.undo.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        conn.undo.redo();
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (sel.length) {
          const made = duplicateObjects(conn.doc, conn.objects, sel);
          if (made.length < sel.length)
            showToast("Object limit reached for this room");
          if (made.length) setSelection(made);
        }
      } else if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          // Ungroup whatever groups the selection touches.
          const groups = [
            ...new Set(
              objects
                .filter((o) => sel.includes(o.id))
                .map((o) => (o.type === "group" ? o.id : o.groupId))
                .filter(Boolean),
            ),
          ];
          if (groups.length) {
            setSelection(ungroupObjects(conn.doc, conn.objects, groups));
          }
        } else if (sel.length > 1) {
          const id = groupObjects(
            conn.doc,
            conn.objects,
            sel,
            getUser()?.id ?? "",
          );
          if (id) setSelection([id]);
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (sel.length) {
          // Deleting a group takes its members with it, and a group left with
          // no members is removed rather than lingering as an empty row.
          deleteObjects(
            conn.doc,
            conn.objects,
            withGroupsResolved(conn.objects, sel),
          );
          setSelection([]);
        }
      } else if (e.key === "Escape") {
        setSelection([]);
        setEditingId(null);
        setFollow(null);
      } else if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
      ) {
        if (!sel.length) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 2;
        const dx =
          e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy =
          e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const patches: Record<string, { x: number; y: number }> = {};
        for (const o of objects) {
          if (sel.includes(o.id)) patches[o.id] = { x: o.x + dx, y: o.y + dy };
        }
        updateMany(conn.doc, conn.objects, patches);
      } else {
        const tools: Record<string, string> = {
          v: "select",
          h: "pan",
          r: "rect",
          o: "ellipse",
          t: "text",
          s: "sticky",
          p: "physics",
          f: "force",
        };
        const t = tools[e.key.toLowerCase()];
        if (t && !mod) useStore.getState().setTool(t as never);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [conn, objects, mayEdit, setSelection, setEditingId, setFollow]);

  // --- drag & drop images ------------------------------------------------
  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      if (!conn || !mayEdit) return;
      const file = Array.from(e.dataTransfer.files).find((f) =>
        f.type.startsWith("image/"),
      );
      if (!file) return;
      const w = toWorld(useStore.getState().viewport, e.clientX, e.clientY);
      try {
        showToast("Uploading image…");
        const {
          url,
          w: iw,
          h: ih,
        } = await uploadImageFile(file, slug, shareToken);
        const scale = Math.min(1, 480 / Math.max(iw, ih));
        const id = createObject(conn.doc, conn.objects, {
          type: "image",
          url,
          x: w.x - (iw * scale) / 2,
          y: w.y - (ih * scale) / 2,
          w: Math.round(iw * scale),
          h: Math.round(ih * scale),
          cornerRadius: 0,
          createdBy: getUser()?.id ?? "",
        });
        if (id) setSelection([id]);
        showToast("Image added");
      } catch (err) {
        showToast(`Image upload failed — ${(err as Error).message}`);
      }
    },
    [conn, slug, shareToken, mayEdit, setSelection, showToast],
  );

  // --- render ------------------------------------------------------------
  if (authed === false) {
    return <UsernameModal onDone={() => setAuthed(true)} />;
  }
  if (roomError) {
    return (
      <div className="error-screen">
        <h2>Can&apos;t open this canvas</h2>
        <p className="muted">{roomError}</p>
        <p className="muted">
          It may have been deleted, or the share link revoked.
        </p>
        <a className="btn primary" href="/">
          Create your own canvas
        </a>
      </div>
    );
  }
  if (!room || !conn || !physics) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Opening {room ? room.name : "room"}…</p>
      </div>
    );
  }

  const editingObj = editingId
    ? objects.find((o) => o.id === editingId)
    : undefined;

  const showHint = synced && objects.length === 0 && mayEdit;

  return (
    <div
      className="room"
      onDrop={(e) => void onDrop(e)}
      onDragOver={(e) => e.preventDefault()}
    >
      <ErrorBoundary>
        <CanvasStage
          conn={conn}
          objects={objects}
          comments={comments}
          peers={peers}
          localState={localState}
          physics={physics}
          onCursorMove={(pos) => sendCursor(pos)}
          onTransformPreview={(deltas) => sendTransform(deltas)}
          nodeRefs={nodeRefs.current}
          stageRef={stageRef}
          readOnly={!mayEdit}
        />
      </ErrorBoundary>
      <TopBar
        room={room}
        peers={peers}
        conn={conn}
        objects={objects}
        mayEdit={mayEdit}
      />
      {mayEdit && <Toolbar conn={conn} slug={slug} shareToken={shareToken} />}
      {mayEdit && (
        <ThoughtComposer
          onPost={(text) => sendThought({ text, postedAt: Date.now() })}
        />
      )}
      <LayersPanel conn={conn} objects={objects} readOnly={!mayEdit} />
      <CommentsPanel
        conn={conn}
        comments={comments}
        room={room}
        peers={peers}
        mayEdit={mayEdit}
      />
      {showShortcuts && (
        <ShortcutSheet onClose={() => setShowShortcuts(false)} />
      )}
      {showCoach && <CoachMarks onDone={() => setShowCoach(false)} />}
      {mayEdit && selection.length > 0 && !editingObj && (
        <StylePanel
          conn={conn}
          objects={objects}
          slug={slug}
          shareToken={shareToken}
        />
      )}
      {mayEdit && editingObj && (
        <TextEditOverlay conn={conn} obj={editingObj} />
      )}
      <ZoomControls objects={objects} />
      <Minimap objects={objects} peers={peers} />
      {replayOpen && (
        <Suspense fallback={null}>
          <TimeTravel slug={slug} />
        </Suspense>
      )}
      {showHint && (
        <div className="canvas-hint">
          <b>This canvas is empty</b>
          <span>
            Press <kbd>R</kbd> and drag to draw a shape, <kbd>S</kbd> for a
            sticky note, or <kbd>T</kbd> for text
          </span>
          <span>
            <kbd>Space</kbd> + drag to pan · scroll to zoom
          </span>
        </div>
      )}
      <Toaster />
    </div>
  );
}
