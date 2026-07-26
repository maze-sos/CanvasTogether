import type Konva from "konva";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layer, Rect, Shape, Stage, Transformer } from "react-konva";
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
import { styleAnchor } from "./anchors";
import { CanvasObject, type ObjectHandlers } from "./CanvasObject";
import { CursorsLayer } from "./CursorsLayer";
import { PeerSelectionsLayer } from "./PeerSelectionsLayer";
import {
  inflate,
  intersects,
  looseBounds,
  type Rect as GRect,
} from "./geometry";

const MIN_SCALE = 0.05;
const MAX_SCALE = 4;

interface Props {
  conn: RoomConnection;
  objects: CanvasObj[];
  peers: PeerState[];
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
  peers,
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

  // Latest-values ref for the (identity-stable) object handlers below. Plain
  // in-render assignment, NOT a useEffect: effects run after paint, which
  // would leave a window where a pointer event reads stale values. The
  // assignment is idempotent and doesn't affect this render's output, so it's
  // safe to do during render (no StrictMode in this app — see main.tsx).
  const latest = useRef({ objects, conn, physics, viewport });
  latest.current = { objects, conn, physics, viewport };

  const panning = useRef<{
    sx: number;
    sy: number;
    vx: number;
    vy: number;
  } | null>(null);
  const creating = useRef<{ id: string; sx: number; sy: number } | null>(null);
  const dragStart = useRef<Map<string, { x: number; y: number }>>(new Map());
  const dragFrame = useRef(0);
  const pinch = useRef<{ dist: number; cx: number; cy: number } | null>(null);
  const forceActive = useRef(false);
  const grabbing = useRef(false);
  const transformFrame = useRef(0);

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
      .filter((n): n is Konva.Node => Boolean(n));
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
    > = { ...physicsOverrides };
    for (const peer of peers) {
      if (!peer.xf) continue;
      for (const [id, t] of Object.entries(peer.xf)) {
        merged[id] = { x: t.x, y: t.y, r: t.r, w: t.w, h: t.h };
      }
    }
    return merged;
  }, [physicsOverrides, peers]);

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
    zoomAt(p.x, p.y, e.evt.deltaY < 0 ? 1.08 : 1 / 1.08);
  };

  const beginPan = (sx: number, sy: number) => {
    panning.current = { sx, sy, vx: viewport.x, vy: viewport.y };
    setFollow(null);
  };

  const startShape = (
    w: { x: number; y: number },
    shape: "rect" | "ellipse" | "triangle",
  ) => {
    const user = getUser();
    const id = createObject(conn.doc, conn.objects, {
      type: "shape",
      shape,
      x: w.x,
      y: w.y,
      w: 4,
      h: 4,
      fill:
        shape === "rect"
          ? "#93c5fd"
          : shape === "ellipse"
            ? "#86efac"
            : "#fca5a5",
      createdBy: user?.id ?? "",
    });
    if (!id) {
      showToast("Object limit reached for this room");
      return;
    }
    creating.current = { id, sx: w.x, sy: w.y };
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
        startShape(w, tool);
        break;
      case "sticky": {
        const id = createObject(conn.doc, conn.objects, {
          type: "sticky",
          x: w.x - 90,
          y: w.y - 90,
          w: 190,
          h: 190,
          fill: "#fde68a",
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
      default:
        break;
    }
  };

  const handlePointerMove = () => {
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
      const { id, sx, sy } = creating.current;
      updateObject(conn.doc, conn.objects, id, {
        x: Math.min(sx, w.x),
        y: Math.min(sy, w.y),
        w: Math.max(4, Math.abs(w.x - sx)),
        h: Math.max(4, Math.abs(w.y - sy)),
      });
      return;
    }
    if (grabbing.current) {
      physics.moveGrab(w);
      return;
    }
    if (forceActive.current) {
      physics.setForce(w, false);
    }
  };

  const handlePointerUp = () => {
    panning.current = null;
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
              !o.hidden &&
              !o.locked &&
              intersects(looseBounds(o), r),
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
        dragStart.current = new Map();
        for (const o of latest.current.objects) {
          if (sel.includes(o.id))
            dragStart.current.set(o.id, { x: o.x, y: o.y });
        }
      },
      onDragMove: (id, x, y) => {
        const start = dragStart.current.get(id);
        if (!start) return;
        const dx = x - start.x;
        const dy = y - start.y;
        if (dragFrame.current) return;
        dragFrame.current = requestAnimationFrame(() => {
          dragFrame.current = 0;
          const patches: Record<string, { x: number; y: number }> = {};
          dragStart.current.forEach((s, oid) => {
            patches[oid] = { x: s.x + dx, y: s.y + dy };
          });
          const { conn: c } = latest.current;
          updateMany(c.doc, c.objects, patches);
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
        const { conn: c, physics: ph } = latest.current;
        updateMany(c.doc, c.objects, patches);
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
    if (Object.keys(patches).length)
      updateMany(conn.doc, conn.objects, patches);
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
        background: "#0f1117",
        touchAction: "none",
      }}
      onWheel={handleWheel}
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
            ctx.fillStyle = "rgba(148,163,184,0.35)";
            ctx.fill();
          }}
        />
      </Layer>

      <Layer>
        {visible.map((o) => (
          <CanvasObject
            key={o.id}
            obj={o}
            override={overrides[o.id]}
            draggable={tool === "select" && !readOnly && !o.locked}
            physicsTool={tool === "physics" && !readOnly && !o.locked}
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
          borderStroke="#60a5fa"
          anchorStroke="#60a5fa"
          anchorFill="#0f1117"
          rotateAnchorOffset={26}
          rotateAnchorCursor="grab"
          anchorStyleFunc={styleAnchor}
          onTransform={handleTransform}
          onTransformEnd={handleTransformEnd}
          boundBoxFunc={(oldBox, newBox) =>
            newBox.width < 8 || newBox.height < 8 ? oldBox : newBox
          }
        />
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
      </Layer>

      <PeerSelectionsLayer
        peers={peers}
        objects={objects}
        scale={viewport.scale}
      />
      <CursorsLayer peers={peers} scale={viewport.scale} />
    </Stage>
  );
}
