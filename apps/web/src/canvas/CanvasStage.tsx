import type Konva from "konva";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Circle,
  Group,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text,
  Transformer,
} from "react-konva";
import type { TransformDelta } from "@rcic/shared";
import { publishDevSnapshot } from "../lib/devHooks";
import { getUser } from "../lib/session";
import type { PhysicsController } from "../physics/engine";
import { toWorld, useStore, visibleWorldBounds } from "../store";
import type { PeerState } from "../yjs/hooks";
import {
  createObject,
  expandSelection,
  updateMany,
  updateObject,
  type CanvasObj,
} from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";
import type { Comment } from "../yjs/comments";
import { styleAnchor } from "./anchors";
import { CanvasObject, type ObjectHandlers } from "./CanvasObject";
import { CursorsLayer } from "./CursorsLayer";
import { PeerSelectionsLayer } from "./PeerSelectionsLayer";
import {
  inflate,
  intersects,
  looseBounds,
  rotatedCenter,
  type Rect as GRect,
} from "./geometry";
import { ContextMenu } from "../components/ContextMenu";
import { useTheme } from "../lib/theme";

const MIN_SCALE = 0.05;
const MAX_SCALE = 4;

/** Walks up from whatever shape was actually hit to the object's own Group
 * (marked `name="obj"`), so a connector released on any part of an object —
 * not just its outermost node — resolves to that object's id. */
function objectIdAt(
  stage: Konva.Stage,
  p: { x: number; y: number },
): string | null {
  let node: Konva.Node | null = stage.getIntersection(p);
  while (node && node.name() !== "obj") node = node.getParent();
  return node ? node.id() || null : null;
}

interface BoxPatch {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/**
 * Recomputes which section each object belongs to after a drag or resize.
 *
 * Membership is purely spatial — an object joins whichever section its center
 * lands in — so it has to be re-checked any time bounds change, not just on
 * drag: dropping an object into a section is the obvious case, but growing or
 * shrinking a section past an object's center should pull it in or drop it
 * exactly the same way. A resized section can affect ANY object on the
 * canvas, not just the ones that were part of this gesture, so that case
 * rescans everything; a plain move/resize only needs to recheck itself.
 */
function computeSectionPatches(
  allObjects: CanvasObj[],
  patches: Record<string, BoxPatch>,
): Record<string, { sectionId: string }> {
  const effective = (o: CanvasObj) => {
    const p = patches[o.id];
    return {
      x: p?.x ?? o.x,
      y: p?.y ?? o.y,
      w: p?.w ?? o.w,
      h: p?.h ?? o.h,
    };
  };
  const sections = allObjects.filter((o) => o.type === "section");
  const sectionResized = sections.some((s) => patches[s.id]);
  const candidates = sectionResized
    ? allObjects.filter((o) => o.type !== "section")
    : allObjects.filter((o) => o.type !== "section" && patches[o.id]);

  const out: Record<string, { sectionId: string }> = {};
  for (const obj of candidates) {
    const eff = effective(obj);
    const cx = eff.x + eff.w / 2;
    const cy = eff.y + eff.h / 2;
    let containing = "";
    for (const sec of sections) {
      const se = effective(sec);
      if (cx >= se.x && cx <= se.x + se.w && cy >= se.y && cy <= se.y + se.h) {
        containing = sec.id;
        break;
      }
    }
    if (containing !== obj.sectionId) out[obj.id] = { sectionId: containing };
  }
  return out;
}

interface Props {
  conn: RoomConnection;
  objects: CanvasObj[];
  comments: Comment[];
  peers: PeerState[];
  localState?: PeerState | null;
  physics: PhysicsController;
  onCursorMove: (pos: { x: number; y: number } | null) => void;
  /** Broadcasts in-flight resize/rotate geometry to peers (throttled). */
  onTransformPreview: (deltas: Record<string, TransformDelta>) => void;
  nodeRefs: Map<string, Konva.Node>;
  stageRef: React.RefObject<Konva.Stage>;
  /** Viewer access: pan, zoom and select, but never mutate. */
  readOnly?: boolean;
}

export function CanvasStage({
  conn,
  objects,
  comments,
  peers,
  localState,
  physics,
  onCursorMove,
  onTransformPreview,
  nodeRefs,
  stageRef,
  readOnly = false,
}: Props) {
  const tool = useStore((s) => s.tool);
  const viewport = useStore((s) => s.viewport);
  const selection = useStore((s) => s.selection);
  const editingId = useStore((s) => s.editingId);
  const physicsOverrides = useStore((s) => s.physicsOverrides);
  const setTool = useStore((s) => s.setTool);
  const setViewport = useStore((s) => s.setViewport);
  const setSelection = useStore((s) => s.setSelection);
  const setEditingId = useStore((s) => s.setEditingId);
  const setFollow = useStore((s) => s.setFollow);
  const showToast = useStore((s) => s.showToast);
  const setPendingCommentAt = useStore((s) => s.setPendingCommentAt);
  const setCommentsPanelOpen = useStore((s) => s.setCommentsPanelOpen);
  const setOpenCommentId = useStore((s) => s.setOpenCommentId);
  const openCommentId = useStore((s) => s.openCommentId);
  const { theme } = useTheme();
  const isLight = theme === "light";
  const bg = isLight ? "#f8fafc" : "#0f1117";
  const dotColor = isLight
    ? "rgba(15, 23, 42, 0.22)"
    : "rgba(148, 163, 184, 0.35)";
  const strokeColor = isLight ? "#2563eb" : "#60a5fa";

  const trRef = useRef<Konva.Transformer>(null);
  const [size, setSize] = useState({
    w: window.innerWidth,
    h: window.innerHeight,
  });
  const [marquee, setMarquee] = useState<{
    sx: number;
    sy: number;
    cx: number;
    cy: number;
  } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    worldPos: { x: number; y: number };
  } | null>(null);

  // Latest-values ref for the (identity-stable) object handlers below. Plain
  // in-render assignment, NOT a useEffect: effects run after paint, which
  // would leave a window where a pointer event reads stale values. The
  // assignment is idempotent and doesn't affect this render's output, so it's
  // safe to do during render (no StrictMode in this app — see main.tsx).
  const latest = useRef({
    objects,
    conn,
    physics,
    viewport,
    onCursorMove,
    onTransformPreview,
  });
  latest.current = {
    objects,
    conn,
    physics,
    viewport,
    onCursorMove,
    onTransformPreview,
  };

  const panning = useRef<{
    sx: number;
    sy: number;
    vx: number;
    vy: number;
  } | null>(null);
  const creating = useRef<{
    id: string;
    sx: number;
    sy: number;
    shape: string;
  } | null>(null);
  const dragStart = useRef<Map<string, { x: number; y: number }>>(new Map());
  const dragFrame = useRef(0);
  const pinch = useRef<{ dist: number; cx: number; cy: number } | null>(null);
  const forceActive = useRef(false);
  const grabbing = useRef(false);
  const transformFrame = useRef(0);
  const connectorDraft = useRef<{ fromId: string } | null>(null);
  const [connectorEnd, setConnectorEnd] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // Local in-flight drag deltas — kept in state so the connector override
  // useMemo can read them reactively and re-route attached lines live.
  const [localDragDeltas, setLocalDragDeltas] = useState<
    Record<string, { x: number; y: number; r: number; w: number; h: number; cr?: number }>
  >({});

  useEffect(() => {
    const onResize = () =>
      setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !(e.target as HTMLElement)?.closest("textarea,input")
      ) {
        setSpaceDown(true);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  /**
   * Ids the transformer actually manipulates.
   *
   * A group draws nothing and has no node, so selecting one has to resolve to
   * its members or the handles vanish. Locked and hidden objects are excluded
   * so they can't be resized out from under the lock.
   */
  const transformIds = useMemo(() => {
    const members = new Map<string, string[]>();
    for (const o of objects) {
      if (!o.groupId) continue;
      members.set(o.groupId, [...(members.get(o.groupId) ?? []), o.id]);
    }
    const usable = new Map(
      objects.filter((o) => !o.locked && !o.hidden).map((o) => [o.id, o]),
    );
    const out: string[] = [];
    for (const id of selection) {
      const obj = usable.get(id);
      if (!obj) continue;
      if (obj.type === "group") {
        for (const memberId of members.get(id) ?? []) {
          if (usable.has(memberId)) out.push(memberId);
        }
      } else {
        out.push(id);
      }
    }
    return out;
  }, [selection, objects]);

  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const nodes = transformIds
      .map((id) => nodeRefs.get(id))
      .filter((n): n is Konva.Node => {
        if (!n) return false;
        return Boolean(n.getParent());
      });
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [transformIds, objects, nodeRefs]);

  // Images with a locked aspect ratio constrain the whole gesture, which is the
  // behaviour people expect when a photo is selected.
  const keepRatio = useMemo(
    () =>
      transformIds.length > 0 &&
      transformIds.every((id) => objects.find((o) => o.id === id)?.keepRatio),
    [transformIds, objects],
  );

  // Viewport culling: render only what's on screen (+margin), plus selected
  // and physics-active objects so interactions never pop out of existence.
  // Groups and hidden objects draw nothing — a group is just a membership
  // marker, and hidden means hidden.
  const visible = useMemo(() => {
    const bounds = inflate(
      visibleWorldBounds(viewport, size.w, size.h),
      240 / viewport.scale,
    );
    const sel = new Set(selection);
    return objects.filter(
      (o) =>
        o.type !== "group" &&
        !o.hidden &&
        (sel.has(o.id) ||
          physicsOverrides[o.id] !== undefined ||
          intersects(looseBounds(o), bounds)),
    );
  }, [objects, viewport, size, selection, physicsOverrides]);

  /**
   * Positions to draw at instead of the document's, from either our own physics
   * simulation or a peer's in-flight gesture. Peer transforms win: if someone
   * is actively resizing an object, that is the freshest truth for it.
   */
  const overrides = useMemo(() => {
    const merged: Record<
      string,
      { x: number; y: number; r: number; w?: number; h?: number }
    > = { ...physicsOverrides, ...localDragDeltas };
    for (const peer of peers) {
      if (!peer.xf) continue;
      for (const [id, t] of Object.entries(peer.xf)) {
        merged[id] = { x: t.x, y: t.y, r: t.r, w: t.w, h: t.h };
      }
    }
    return merged;
  }, [physicsOverrides, localDragDeltas, peers]);

  /**
   * Connector lines have no geometry of their own — they snap to two other
   * objects and re-route as either moves, including live during someone
   * else's in-flight drag/resize (reads the same `overrides` above, not just
   * the committed document), so the line never lags a beat behind either end.
   */
  const connectorOverrides = useMemo(() => {
    const byId = new Map(objects.map((o) => [o.id, o]));
    const out: Record<
      string,
      {
        x: number;
        y: number;
        r: number;
        points: [number, number, number, number];
      }
    > = {};
    for (const o of objects) {
      if (o.shape !== "line" || !o.connectFrom || !o.connectTo) continue;
      const from = byId.get(o.connectFrom);
      const to = byId.get(o.connectTo);
      if (!from || !to) continue;
      const fo = overrides[from.id];
      const to_ = overrides[to.id];
      const fromCenter = rotatedCenter({
        x: fo?.x ?? from.x,
        y: fo?.y ?? from.y,
        w: fo?.w ?? from.w,
        h: fo?.h ?? from.h,
        rotation: fo?.r ?? from.rotation,
      });
      const toCenter = rotatedCenter({
        x: to_?.x ?? to.x,
        y: to_?.y ?? to.y,
        w: to_?.w ?? to.w,
        h: to_?.h ?? to.h,
        rotation: to_?.r ?? to.rotation,
      });
      out[o.id] = {
        x: 0,
        y: 0,
        r: 0,
        points: [fromCenter.x, fromCenter.y, toCenter.x, toCenter.y],
      };
    }
    return out;
  }, [objects, overrides]);

  const finalOverrides = useMemo(
    () => ({ ...overrides, ...connectorOverrides }),
    [overrides, connectorOverrides],
  );

  // Lets the end-to-end drills observe what this client believes. Compiled out
  // of production builds.
  useEffect(() => {
    publishDevSnapshot({
      objects: () => objects,
      previewWidth: () => {
        for (const peer of peers) {
          const first = peer.xf && Object.values(peer.xf)[0];
          if (first) return first.w;
        }
        return null;
      },
      peerSelectionCount: () =>
        peers.reduce((n, p) => n + (p.selection?.length ?? 0), 0),
      screenRect: (id: string) => {
        const obj = objects.find((o) => o.id === id);
        if (!obj) return null;
        const v = latest.current.viewport;
        return {
          x: obj.x * v.scale + v.x,
          y: obj.y * v.scale + v.y,
          w: obj.w * v.scale,
          h: obj.h * v.scale,
        };
      },
    });
  }, [objects, peers]);

  const zoomAt = useCallback(
    (sx: number, sy: number, factor: number) => {
      const scale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, viewport.scale * factor),
      );
      if (scale === viewport.scale) return;
      const wx = (sx - viewport.x) / viewport.scale;
      const wy = (sy - viewport.y) / viewport.scale;
      setViewport({ x: sx - wx * scale, y: sy - wy * scale, scale });
      setFollow(null);
    },
    [viewport, setViewport, setFollow],
  );

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    const p = stage?.getPointerPosition();
    if (!p) return;

    if (e.evt.ctrlKey || e.evt.metaKey) {
      // Trackpad pinch or Ctrl+scroll -> Zoom at pointer
      const factor = e.evt.deltaY < 0 ? 1.08 : 1 / 1.08;
      zoomAt(p.x, p.y, factor);
    } else {
      // 2-finger slide or scroll -> Pan canvas
      setViewport({
        x: viewport.x - e.evt.deltaX,
        y: viewport.y - e.evt.deltaY,
        scale: viewport.scale,
      });
      setFollow(null);
    }
  };

  const beginPan = (sx: number, sy: number) => {
    panning.current = { sx, sy, vx: viewport.x, vy: viewport.y };
    setFollow(null);
  };

  const SHAPE_FILL: Record<string, string> = {
    rect: "#93c5fd",
    ellipse: "#86efac",
    triangle: "#fca5a5",
    polygon: "#c4b5fd",
    star: "#fcd34d",
  };

  const startShape = (
    w: { x: number; y: number },
    shape: "rect" | "ellipse" | "triangle" | "polygon" | "star",
  ) => {
    const user = getUser();
    const pending = useStore.getState().pendingShape;
    const id = createObject(conn.doc, conn.objects, {
      type: "shape",
      shape,
      x: w.x,
      y: w.y,
      w: 4,
      h: 4,
      fill: SHAPE_FILL[shape] ?? "#93c5fd",
      sides: pending.sides,
      starPoints: pending.starPoints,
      createdBy: user?.id ?? "",
    });
    if (!id) {
      showToast("Object limit reached for this room");
      return;
    }
    creating.current = { id, sx: w.x, sy: w.y, shape };
  };

  /** Line/arrow drag-to-draw: unlike other shapes, w or h may legitimately be 0
   * (a perfectly horizontal or vertical line), so there's no minimum-size floor. */
  const startLine = (w: { x: number; y: number }, shape: "line" | "arrow") => {
    const user = getUser();
    const pending = useStore.getState().pendingShape;
    const id = createObject(conn.doc, conn.objects, {
      type: "shape",
      shape,
      x: w.x,
      y: w.y,
      w: 4,
      h: 4,
      fill: "#e5e7eb",
      stroke: "#e5e7eb",
      dash: pending.dash,
      createdBy: user?.id ?? "",
    });
    if (!id) {
      showToast("Object limit reached for this room");
      return;
    }
    creating.current = { id, sx: w.x, sy: w.y, shape };
  };

  const handlePointerDown = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => {
    const stage = stageRef.current;
    if (!stage) return;
    const isStage = e.target === stage;
    const mouseEvt = e.evt as MouseEvent;
    const p = stage.getPointerPosition();
    if (!p) return;
    const w = toWorld(viewport, p.x, p.y);

    if (tool === "pan" || spaceDown || mouseEvt.button === 1) {
      beginPan(p.x, p.y);
      return;
    }
    // Viewers may look around and select, but no tool that creates or moves
    // anything is available to them.
    if (readOnly) {
      if (isStage) {
        if (!mouseEvt.shiftKey) setSelection([]);
        setMarquee({ sx: w.x, sy: w.y, cx: w.x, cy: w.y });
      }
      return;
    }
    if (tool === "force") {
      forceActive.current = true;
      physics.setForce(w, mouseEvt.shiftKey === true);
      return;
    }
    if (!isStage) return; // object handlers manage their own pointer-down

    switch (tool) {
      case "select":
        if (!mouseEvt.shiftKey) setSelection([]);
        setMarquee({ sx: w.x, sy: w.y, cx: w.x, cy: w.y });
        setEditingId(null);
        break;
      case "rect":
      case "ellipse":
      case "triangle":
      case "polygon":
      case "star":
        startShape(w, tool);
        break;
      case "line":
      case "arrow":
        startLine(w, tool);
        break;
      case "comment":
        setPendingCommentAt(w);
        setCommentsPanelOpen(true);
        setTool("select");
        break;
      case "sticky": {
        const id = createObject(conn.doc, conn.objects, {
          type: "sticky",
          x: w.x - 90,
          y: w.y - 90,
          w: 190,
          h: 190,
          fill: "#fde68a",
          cornerRadius: 4,
          createdBy: getUser()?.id ?? "",
        });
        if (id) {
          setSelection([id]);
          setEditingId(id);
          setTool("select");
        } else showToast("Object limit reached for this room");
        break;
      }
      case "text": {
        const id = createObject(conn.doc, conn.objects, {
          type: "text",
          x: w.x,
          y: w.y - 12,
          w: 280,
          h: 40,
          fill: "#111827",
          createdBy: getUser()?.id ?? "",
        });
        if (id) {
          setSelection([id]);
          setEditingId(id);
          setTool("select");
        } else showToast("Object limit reached for this room");
        break;
      }
      case "section": {
        const id = createObject(conn.doc, conn.objects, {
          type: "section",
          name: "Section",
          x: w.x - 160,
          y: w.y - 120,
          w: 320,
          h: 240,
          fill: "rgba(109, 141, 250, 0.08)",
          stroke: "#6d8dfa",
          createdBy: getUser()?.id ?? "",
        });
        if (id) {
          setSelection([id]);
          setTool("select");
        } else showToast("Object limit reached for this room");
        break;
      }
      default:
        break;
    }
  };

  const handlePointerMove = (
    e?: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => {
    const stage = stageRef.current;
    if (!stage) return;
    const p = stage.getPointerPosition();
    if (!p) return;
    const w = toWorld(viewport, p.x, p.y);
    onCursorMove(w);

    if (panning.current) {
      const { sx, sy, vx, vy } = panning.current;
      setViewport({
        x: vx + (p.x - sx),
        y: vy + (p.y - sy),
        scale: viewport.scale,
      });
      return;
    }
    if (marquee) {
      setMarquee({ ...marquee, cx: w.x, cy: w.y });
      return;
    }
    if (creating.current) {
      const { id, sx, sy, shape } = creating.current;
      const isLine = shape === "line" || shape === "arrow";
      // Lines/arrows may be perfectly horizontal or vertical; every other
      // shape keeps a minimum visible size while dragging.
      const floor = isLine ? 0 : 4;
      updateObject(conn.doc, conn.objects, id, {
        x: Math.min(sx, w.x),
        y: Math.min(sy, w.y),
        w: Math.max(floor, Math.abs(w.x - sx)),
        h: Math.max(floor, Math.abs(w.y - sy)),
        // The bounding box alone loses which diagonal was dragged (down-right
        // vs down-left); flip records it so the line renders the right way.
        ...(isLine ? { flip: w.x - sx < 0 !== w.y - sy < 0 } : {}),
      });
      return;
    }
    if (connectorDraft.current) {
      setConnectorEnd(w);
      return;
    }
    if (grabbing.current) {
      physics.moveGrab(w);
      return;
    }
    if (forceActive.current) {
      const shiftKey = (e?.evt as MouseEvent | undefined)?.shiftKey === true;
      physics.setForce(w, shiftKey);
    }
  };

  const handlePointerUp = () => {
    panning.current = null;
    if (connectorDraft.current) {
      const { fromId } = connectorDraft.current;
      connectorDraft.current = null;
      setConnectorEnd(null);
      const stage = stageRef.current;
      const p = stage?.getPointerPosition();
      const w = p ? toWorld(viewport, p.x, p.y) : null;
      const toId = stage && p ? objectIdAt(stage, p) : null;
      const from = objects.find((o) => o.id === fromId);
      if (from && toId && toId !== fromId) {
        // Snapped to a second object: a live-routed connector, not a fixed line.
        const to = objects.find((o) => o.id === toId);
        if (to) {
          const fc = rotatedCenter(from);
          const tc = rotatedCenter(to);
          const id = createObject(conn.doc, conn.objects, {
            type: "shape",
            shape: "line",
            connectFrom: fromId,
            connectTo: toId,
            x: Math.min(fc.x, tc.x),
            y: Math.min(fc.y, tc.y),
            w: Math.max(4, Math.abs(tc.x - fc.x)),
            h: Math.max(4, Math.abs(tc.y - fc.y)),
            stroke: "#e5e7eb",
            createdBy: getUser()?.id ?? "",
          });
          if (id) setSelection([id]);
        }
      } else if (from && w) {
        // Released over empty canvas: a plain floating line from the start object.
        const fc = rotatedCenter(from);
        const id = createObject(conn.doc, conn.objects, {
          type: "shape",
          shape: "line",
          x: Math.min(fc.x, w.x),
          y: Math.min(fc.y, w.y),
          w: Math.max(4, Math.abs(w.x - fc.x)),
          h: Math.max(4, Math.abs(w.y - fc.y)),
          flip: w.x - fc.x < 0 !== w.y - fc.y < 0,
          stroke: "#e5e7eb",
          createdBy: getUser()?.id ?? "",
        });
        if (id) setSelection([id]);
      }
      setTool("select");
    }
    if (marquee) {
      const r: GRect = {
        x: Math.min(marquee.sx, marquee.cx),
        y: Math.min(marquee.sy, marquee.cy),
        w: Math.abs(marquee.cx - marquee.sx),
        h: Math.abs(marquee.cy - marquee.sy),
      };
      if (r.w > 4 || r.h > 4) {
        const hits = objects
          .filter(
            (o) =>
              o.type !== "group" &&
              o.type !== "section" &&
              !o.hidden &&
              !o.locked &&
              intersects(
                o.rotation !== 0
                  ? looseBounds(o)
                  : { x: o.x, y: o.y, w: o.w, h: o.h },
                r,
              ),
          )
          .map((o) => o.id);
        // Marquee over one member of a group takes the whole group with it.
        setSelection(expandSelection(conn.objects, hits));
      }
      setMarquee(null);
    }
    if (creating.current) {
      const { id, sx, sy } = creating.current;
      const obj = objects.find((o) => o.id === id);
      // A plain click (no drag) gets a sensible default size.
      if (!obj || (obj.w <= 8 && obj.h <= 8)) {
        updateObject(conn.doc, conn.objects, id, {
          x: sx - 80,
          y: sy - 50,
          w: 160,
          h: 100,
        });
      }
      setSelection([id]);
      setTool("select");
      creating.current = null;
    }
    if (grabbing.current) {
      physics.release();
      grabbing.current = false;
    }
    if (forceActive.current) {
      physics.clearForce();
      forceActive.current = false;
    }
  };

  const handleTouchMove = (e: Konva.KonvaEventObject<TouchEvent>) => {
    const touches = e.evt.touches;
    if (touches.length === 2) {
      e.evt.preventDefault();
      const [a, b] = [touches[0], touches[1]];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const cx = (a.clientX + b.clientX) / 2;
      const cy = (a.clientY + b.clientY) / 2;
      if (pinch.current) {
        const factor = dist / pinch.current.dist;
        zoomAt(cx, cy, factor);
        const v = useStore.getState().viewport;
        setViewport({
          x: v.x + (cx - pinch.current.cx),
          y: v.y + (cy - pinch.current.cy),
          scale: v.scale,
        });
      }
      pinch.current = { dist, cx, cy };
      return;
    }
    handlePointerMove();
  };

  // --- object interaction handlers -------------------------------------
  // Identity-stable for the life of the mount: closures read live values via
  // `latest` instead of closing over `objects`/`conn`/`physics`/`viewport`,
  // so this object never churns and CanvasObject's memo() can rely on it.
  const handlers: ObjectHandlers = useMemo(
    () => ({
      onSelect: (id, additive) => {
        const { conn: c } = latest.current;
        // Clicking any member selects its whole group — the group is the unit
        // you manipulate until you explicitly enter it (double-click).
        const ids = expandSelection(c.objects, [id]);
        const sel = useStore.getState().selection;
        if (additive) {
          const already = ids.every((i) => sel.includes(i));
          setSelection(
            already
              ? sel.filter((s) => !ids.includes(s))
              : [...new Set([...sel, ...ids])],
          );
        } else if (!ids.every((i) => sel.includes(i))) {
          setSelection(ids);
        }
      },
      onDblClick: (id) => {
        const obj = latest.current.objects.find((o) => o.id === id);
        if (obj && (obj.type === "text" || obj.type === "sticky")) {
          setSelection([id]);
          setEditingId(id);
        } else if (obj?.groupId) {
          // Enter the group: select the one member that was clicked.
          setSelection([id]);
        }
      },
      onDragStart: (id) => {
        let sel = useStore.getState().selection;
        if (!sel.includes(id)) {
          sel = expandSelection(latest.current.conn.objects, [id]);
          setSelection(sel);
        }
        // Dragging a section carries whatever was dropped into it along, the
        // same way dragging a group carries its members — a lightweight
        // frame rather than a real parent/child relationship.
        const withSectionMembers = new Set(sel);
        for (const sid of sel) {
          const sec = latest.current.objects.find((o) => o.id === sid);
          if (sec?.type !== "section") continue;
          for (const o of latest.current.objects) {
            if (o.sectionId === sid) withSectionMembers.add(o.id);
          }
        }
        dragStart.current = new Map();
        for (const o of latest.current.objects) {
          if (withSectionMembers.has(o.id))
            dragStart.current.set(o.id, { x: o.x, y: o.y });
        }
      },
      onDragMove: (id, x, y) => {
        const stage = stageRef.current;
        if (stage) {
          const p = stage.getPointerPosition();
          if (p)
            latest.current.onCursorMove(
              toWorld(latest.current.viewport, p.x, p.y),
            );
        }
        const start = dragStart.current.get(id);
        if (!start) return;
        const dx = x - start.x;
        const dy = y - start.y;
        dragStart.current.forEach((s, oid) => {
          if (oid !== id) {
            const node = nodeRefs.get(oid);
            if (node) {
              node.x(s.x + dx);
              node.y(s.y + dy);
            }
          }
        });

        if (dragFrame.current) return;
        dragFrame.current = requestAnimationFrame(() => {
          dragFrame.current = 0;
          // Broadcast the in-flight position over awareness, same as resize/
          // rotate — writing to the doc every frame here would fire a full
          // observeDeep + re-render cascade on every frame of the drag, on
          // this very client, competing with the browser for the frame that's
          // supposed to just move a Konva node. One authoritative write still
          // lands on release, in onDragEnd.
          const { objects: objs, onTransformPreview: preview } = latest.current;
          const deltas: Record<string, TransformDelta> = {};
          dragStart.current.forEach((s, oid) => {
            const obj = objs.find((o) => o.id === oid);
            if (!obj) return;
            deltas[oid] = {
              x: s.x + dx,
              y: s.y + dy,
              r: obj.rotation,
              w: obj.w,
              h: obj.h,
            };
          });
          preview(deltas);
          // Also update React state so connector overrides re-compute locally,
          // making attached lines re-route live during the local user's drag.
          setLocalDragDeltas(deltas);
        });
      },
      onDragEnd: (id, x, y) => {
        const start = dragStart.current.get(id);
        if (!start) return;
        const dx = x - start.x;
        const dy = y - start.y;
        const patches: Record<string, { x: number; y: number }> = {};
        dragStart.current.forEach((s, oid) => {
          patches[oid] = { x: s.x + dx, y: s.y + dy };
        });
        const {
          conn: c,
          physics: ph,
          onTransformPreview: preview,
          objects: liveObjects,
        } = latest.current;

        // Whichever section an object's new center lands in, it joins — the
        // same "drop it inside" gesture that adds an object to an empty
        // section. A section dragged together with its own members (they're
        // all in `patches` too) doesn't move relative to it, so this is a
        // no-op for them; it only fires for something that actually crossed
        // a section's boundary.
        const sectionPatches = computeSectionPatches(liveObjects, patches);

        updateMany(c.doc, c.objects, patches);
        if (Object.keys(sectionPatches).length) {
          updateMany(c.doc, c.objects, sectionPatches);
        }
        
        // Delay clearing the preview so that the local Yjs observer has a frame
        // to catch up and trigger a React re-render. This prevents the object
        // from glitching back to its original position for one frame.
        setTimeout(() => {
          preview({});
          setLocalDragDeltas({});
        }, 50);

        ph.nudgeFromDrag(id, dx, dy);
        dragStart.current = new Map();
      },
      onPhysicsGrab: (id) => {
        const stage = stageRef.current;
        if (!stage) return;
        const p = stage.getPointerPosition();
        if (!p) return;
        grabbing.current = true;
        latest.current.physics.grab(
          id,
          toWorld(latest.current.viewport, p.x, p.y),
        );
      },
      onConnectorStart: (id) => {
        connectorDraft.current = { fromId: id };
        const stage = stageRef.current;
        const p = stage?.getPointerPosition();
        if (p) setConnectorEnd(toWorld(latest.current.viewport, p.x, p.y));
      },
      registerNode: (id, node) => {
        if (node) nodeRefs.set(id, node);
        else nodeRefs.delete(id);
      },
    }),
    [setSelection, setEditingId, nodeRefs, stageRef],
  );

  /** Live geometry of the objects currently under the transformer. */
  const readTransform = (): Record<string, TransformDelta> => {
    const out: Record<string, TransformDelta> = {};
    for (const id of transformIds) {
      const node = nodeRefs.get(id);
      const obj = objects.find((o) => o.id === id);
      if (!node || !obj) continue;
      out[id] = {
        x: node.x(),
        y: node.y(),
        r: Math.round(node.rotation() * 10) / 10,
        w: Math.max(8, obj.w * node.scaleX()),
        h: Math.max(8, obj.h * node.scaleY()),
      };
    }
    return out;
  };

  /**
   * Resizing and rotating used to reach other people only on release, so a
   * two-second gesture arrived as a single jump at the end.
   *
   * The in-flight geometry goes over awareness rather than Yjs — the same
   * channel physics uses. Writing size to the document mid-gesture is not an
   * option: the transformed node is a Konva Group with no intrinsic size, so
   * its width lives on its children while the handles drive the Group's scale,
   * and folding one into the other every frame makes the two chase each other.
   * One authoritative write still lands on release.
   */
  const handleTransform = () => {
    // Konva suppresses the Stage's own mousemove/pointermove entirely while
    // a transform is in progress (see Konva.isTransforming() in Stage._pointermove),
    // so the usual onMouseMove -> onCursorMove path goes silent for the whole
    // gesture. Pull the pointer position directly instead, the same way
    // onDragMove already does for plain drags.
    const stage = stageRef.current;
    if (stage) {
      const p = stage.getPointerPosition();
      if (p) onCursorMove(toWorld(viewport, p.x, p.y));
    }
    if (transformFrame.current) return;
    transformFrame.current = requestAnimationFrame(() => {
      transformFrame.current = 0;
      onTransformPreview(readTransform());
    });
  };

  const handleTransformEnd = () => {
    if (transformFrame.current) {
      cancelAnimationFrame(transformFrame.current);
      transformFrame.current = 0;
    }
    const patches: Record<string, Partial<CanvasObj>> = {};
    for (const [id, t] of Object.entries(readTransform())) {
      patches[id] = { x: t.x, y: t.y, rotation: t.r, w: t.w, h: t.h };
      nodeRefs.get(id)?.scale({ x: 1, y: 1 });
    }
    if (Object.keys(patches).length) {
      // Resizing a section can pull in or drop objects just like dragging
      // one into it does; resizing a plain object can carry it across a
      // section's edge the same way.
      const sectionPatches = computeSectionPatches(objects, patches);
      updateMany(conn.doc, conn.objects, patches);
      if (Object.keys(sectionPatches).length) {
        updateMany(conn.doc, conn.objects, sectionPatches);
      }
    }
    onTransformPreview({}); // stop previewing; the document is now the truth
  };

  const cursorStyle =
    tool === "pan" || spaceDown
      ? "grab"
      : tool === "select"
        ? "default"
        : tool === "force"
          ? "crosshair"
          : "crosshair";

  return (
    <>
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        x={viewport.x}
        y={viewport.y}
        scaleX={viewport.scale}
        scaleY={viewport.scale}
        style={{
          cursor: cursorStyle,
          background: bg,
          touchAction: "none",
        }}
        onWheel={handleWheel}
        onContextMenu={(e) => {
          e.evt.preventDefault();
          const stage = stageRef.current;
          if (!stage) return;
          const p = stage.getPointerPosition();
          if (!p) return;
          setContextMenu({
            x: e.evt.clientX,
            y: e.evt.clientY,
            worldPos: toWorld(viewport, p.x, p.y),
          });
        }}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={() => {
          onCursorMove(null);
          handlePointerUp();
        }}
        onTouchStart={(e) => {
          if (e.evt.touches.length === 2) return;
          handlePointerDown(e);
        }}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => {
          pinch.current = null;
          handlePointerUp();
        }}
      >
        {/* Dot grid that follows the viewport */}
        <Layer listening={false}>
          <Shape
            sceneFunc={(ctx) => {
              const spacing =
                viewport.scale > 0.5 ? 48 : viewport.scale > 0.15 ? 192 : 768;
              const b = visibleWorldBounds(viewport, size.w, size.h);
              const x0 = Math.floor(b.x / spacing) * spacing;
              const y0 = Math.floor(b.y / spacing) * spacing;
              ctx.beginPath();
              const r = 1.2 / viewport.scale;
              for (let x = x0; x < b.x + b.w + spacing; x += spacing) {
                for (let y = y0; y < b.y + b.h + spacing; y += spacing) {
                  ctx.moveTo(x + r, y);
                  ctx.arc(x, y, r, 0, Math.PI * 2);
                }
              }
              ctx.fillStyle = dotColor;
              ctx.fill();
            }}
          />
        </Layer>

        <Layer>
          {visible.map((o) => (
            <CanvasObject
              key={o.id}
              obj={o}
              override={finalOverrides[o.id]}
              draggable={tool === "select" && !readOnly && !o.locked}
              physicsTool={tool === "physics" && !readOnly && !o.locked}
              connectorTool={tool === "connector" && !readOnly && !o.locked}
              editing={editingId === o.id}
              handlers={handlers}
            />
          ))}
          <Transformer
            ref={trRef}
            rotateEnabled={!readOnly}
            resizeEnabled={!readOnly}
            flipEnabled={false}
            keepRatio={keepRatio}
            anchorSize={9}
            anchorCornerRadius={2}
            borderStroke={strokeColor}
            anchorStroke={strokeColor}
            anchorFill={isLight ? "#ffffff" : "#0f1117"}
            rotateAnchorOffset={26}
            rotateAnchorCursor="grab"
            anchorStyleFunc={styleAnchor}
            onTransform={handleTransform}
            onTransformEnd={handleTransformEnd}
            boundBoxFunc={(oldBox, newBox) =>
              newBox.width < 8 || newBox.height < 8 ? oldBox : newBox
            }
          />
          {!readOnly &&
            selection.length === 1 &&
            (() => {
              const obj = objects.find((o) => o.id === selection[0]);
              if (!obj || obj.locked || obj.hidden) return null;
              const isRoundable =
                obj.type === "sticky" ||
                (obj.type === "shape" && obj.shape === "rect");
              if (!isRoundable) return null;
              // Rect/sticky objects are never connectors, so this is always
              // the plain resize/physics override shape, never the
              // connector's world-space points.
              const ov = finalOverrides[obj.id] as
                Record<string, number> | undefined;
              const bw = ov?.w ?? obj.w;
              const bh = ov?.h ?? obj.h;
              const bx = ov?.x ?? obj.x;
              const by = ov?.y ?? obj.y;
              const br = ov?.r ?? obj.rotation;
              const maxRadius = Math.min(bw, bh) / 2;
              const radius = Math.min(ov?.cr ?? obj.cornerRadius, maxRadius);
              const handleRadius = (obj: number) => obj / viewport.scale;
              const displayRadius = Math.max(16 / viewport.scale, radius);
              return (
                <Group x={bx} y={by} rotation={br} listening={!readOnly}>
                  <Circle
                    x={displayRadius}
                    y={displayRadius}
                    radius={handleRadius(6)}
                    fill={strokeColor}
                    stroke={isLight ? "#ffffff" : "#0f1117"}
                    strokeWidth={handleRadius(1.5)}
                    draggable
                    onMouseEnter={(e) => {
                      const stage = e.target.getStage();
                      if (stage) stage.container().style.cursor = "grab";
                    }}
                    onMouseLeave={(e) => {
                      const stage = e.target.getStage();
                      if (stage) stage.container().style.cursor = "";
                    }}
                    onDragMove={(e) => {
                      const nr = Math.max(
                        0,
                        Math.min((e.target.x() + e.target.y()) / 2, maxRadius),
                      );
                      e.target.position({ x: nr, y: nr });
                      const payload = {
                        [obj.id]: { x: bx, y: by, w: bw, h: bh, r: br, cr: nr },
                      };
                      onTransformPreview(payload);
                      setLocalDragDeltas(payload);
                    }}
                    onDragEnd={(e) => {
                      const nr = Math.max(
                        0,
                        Math.min((e.target.x() + e.target.y()) / 2, maxRadius),
                      );
                      updateObject(conn.doc, conn.objects, obj.id, {
                        cornerRadius: nr,
                      });
                      setTimeout(() => {
                        onTransformPreview({});
                        setLocalDragDeltas({});
                      }, 50);
                    }}
                  />
                </Group>
              );
            })()}
          {marquee && (
            <Rect
              x={Math.min(marquee.sx, marquee.cx)}
              y={Math.min(marquee.sy, marquee.cy)}
              width={Math.abs(marquee.cx - marquee.sx)}
              height={Math.abs(marquee.cy - marquee.sy)}
              fill="rgba(96,165,250,0.12)"
              stroke="#60a5fa"
              strokeWidth={1 / viewport.scale}
              listening={false}
            />
          )}
          {connectorEnd &&
            connectorDraft.current &&
            (() => {
              const from = objects.find(
                (o) => o.id === connectorDraft.current?.fromId,
              );
              if (!from) return null;
              const fc = rotatedCenter(from);
              return (
                <Line
                  points={[fc.x, fc.y, connectorEnd.x, connectorEnd.y]}
                  stroke="#60a5fa"
                  strokeWidth={1.5 / viewport.scale}
                  dash={[6 / viewport.scale, 4 / viewport.scale]}
                  listening={false}
                />
              );
            })()}
        </Layer>

        <PeerSelectionsLayer
          peers={peers}
          objects={objects}
          scale={viewport.scale}
        />
        <Layer>
          {comments
            .filter((c) => !c.parentId && !c.resolved)
            .map((c) => {
              const replyCount = comments.filter(
                (r) => r.parentId === c.id,
              ).length;
              const isOpen = openCommentId === c.id;
              const inv = 1 / viewport.scale;
              return (
                <Group
                  key={c.id}
                  x={c.x}
                  y={c.y}
                  scaleX={inv}
                  scaleY={inv}
                  onClick={(e) => {
                    e.cancelBubble = true;
                    setOpenCommentId(c.id);
                    setCommentsPanelOpen(true);
                    setViewport({
                      x: window.innerWidth / 2 - c.x * viewport.scale,
                      y: window.innerHeight / 2 - c.y * viewport.scale,
                      scale: viewport.scale,
                    });
                  }}
                  onMouseEnter={(e) => {
                    const stage = e.target.getStage();
                    if (stage) stage.container().style.cursor = "pointer";
                  }}
                  onMouseLeave={(e) => {
                    const stage = e.target.getStage();
                    if (stage) stage.container().style.cursor = "";
                  }}
                >
                  <Circle
                    radius={isOpen ? 12 : 10}
                    fill={c.authorColor}
                    stroke="#ffffff"
                    strokeWidth={isOpen ? 2.5 : 1.5}
                    shadowColor="rgba(0,0,0,0.4)"
                    shadowBlur={6}
                  />
                  <Text
                    text="!"
                    x={-3}
                    y={-7}
                    fontSize={13}
                    fontStyle="bold"
                    fill="#ffffff"
                  />
                  {replyCount > 0 && (
                    <>
                      <Circle
                        x={9}
                        y={-9}
                        radius={7}
                        fill="#ef4444"
                        stroke="#ffffff"
                        strokeWidth={1}
                      />
                      <Text
                        text={String(Math.min(9, replyCount))}
                        x={9 - (replyCount > 9 ? 6 : 3)}
                        y={-13}
                        fontSize={9}
                        fontStyle="bold"
                        fill="#ffffff"
                      />
                    </>
                  )}
                </Group>
              );
            })}
        </Layer>
        <CursorsLayer
          peers={localState ? [...peers, localState] : peers}
          localClientId={localState?.clientId}
          scale={viewport.scale}
        />
      </Stage>
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          worldPos={contextMenu.worldPos}
          conn={conn}
          objects={objects}
          readOnly={readOnly}
          onClose={() => setContextMenu(null)}
        />
      )}
    </>
  );
}
