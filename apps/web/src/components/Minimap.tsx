import { useEffect, useRef } from "react";
import { useStore, visibleWorldBounds } from "../store";
import { contentBounds } from "../canvas/geometry";
import type { PeerState } from "../yjs/hooks";
import type { CanvasObj } from "../yjs/objects";

const W = 230;
const H = 150;

interface Props {
  objects: CanvasObj[];
  peers: PeerState[];
}

const REDRAW_MS = 80;

/** Minimap + radar: object layout, my viewport, and other users' viewports live. */
export function Minimap({ objects, peers }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewport = useStore((s) => s.viewport);
  const setViewport = useStore((s) => s.setViewport);
  const setFollow = useStore((s) => s.setFollow);
  const worldRef = useRef({ x: 0, y: 0, w: 1, h: 1, k: 1 });
  const lastDraw = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Peer cursors update at up to 30Hz per moving user — trailing-edge
  // throttle the full-canvas redraw so a burst coalesces into ~12fps while
  // still always ending on the latest state (never frozen on a stale frame).
  useEffect(() => {
    const draw = () => {
      lastDraw.current = performance.now();
      const ctx = canvasRef.current?.getContext("2d");
      if (!ctx) return;

      const myView = visibleWorldBounds(
        viewport,
        window.innerWidth,
        window.innerHeight,
      );
      let minX = myView.x;
      let minY = myView.y;
      let maxX = myView.x + myView.w;
      let maxY = myView.y + myView.h;
      const cb = contentBounds(objects);
      if (cb) {
        minX = Math.min(minX, cb.x);
        minY = Math.min(minY, cb.y);
        maxX = Math.max(maxX, cb.x + cb.w);
        maxY = Math.max(maxY, cb.y + cb.h);
      }
      for (const p of peers) {
        if (!p.viewport) continue;
        minX = Math.min(minX, p.viewport.x);
        minY = Math.min(minY, p.viewport.y);
        maxX = Math.max(maxX, p.viewport.x + p.viewport.w);
        maxY = Math.max(maxY, p.viewport.y + p.viewport.h);
      }
      const pad = Math.max((maxX - minX) * 0.05, (maxY - minY) * 0.05, 100);
      minX -= pad;
      minY -= pad;
      maxX += pad;
      maxY += pad;
      const k = Math.min(W / (maxX - minX), H / (maxY - minY));
      const ox = (W - (maxX - minX) * k) / 2;
      const oy = (H - (maxY - minY) * k) / 2;
      worldRef.current = {
        x: minX - ox / k,
        y: minY - oy / k,
        w: W / k,
        h: H / k,
        k,
      };

      const sx = (wx: number) => (wx - minX) * k + ox;
      const sy = (wy: number) => (wy - minY) * k + oy;

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "rgba(17,24,39,0.92)";
      ctx.fillRect(0, 0, W, H);

      for (const o of objects) {
        ctx.fillStyle =
          o.type === "sticky" || o.type === "shape" ? o.fill : "#64748b";
        ctx.globalAlpha = 0.9;
        ctx.fillRect(
          sx(o.x),
          sy(o.y),
          Math.max(2, o.w * k),
          Math.max(2, o.h * k),
        );
      }
      ctx.globalAlpha = 1;

      for (const p of peers) {
        if (!p.viewport || !p.user) continue;
        ctx.strokeStyle = p.user.color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(
          sx(p.viewport.x),
          sy(p.viewport.y),
          p.viewport.w * k,
          p.viewport.h * k,
        );
        if (p.cursor) {
          ctx.fillStyle = p.user.color;
          ctx.beginPath();
          ctx.arc(sx(p.cursor.x), sy(p.cursor.y), 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.strokeStyle = "#f9fafb";
      ctx.lineWidth = 2;
      ctx.strokeRect(sx(myView.x), sy(myView.y), myView.w * k, myView.h * k);
    };

    const elapsed = performance.now() - lastDraw.current;
    if (elapsed >= REDRAW_MS) {
      draw();
    } else if (!pending.current) {
      pending.current = setTimeout(() => {
        pending.current = null;
        draw();
      }, REDRAW_MS - elapsed);
    }
    return () => {
      if (pending.current) {
        clearTimeout(pending.current);
        pending.current = null;
      }
    };
  }, [objects, peers, viewport]);

  const jump = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const w = worldRef.current;
    const wx = w.x + (mx / W) * w.w;
    const wy = w.y + (my / H) * w.h;
    setFollow(null);
    setViewport({
      x: window.innerWidth / 2 - wx * viewport.scale,
      y: window.innerHeight / 2 - wy * viewport.scale,
      scale: viewport.scale,
    });
  };

  return (
    <div className="minimap-wrap">
      <canvas
        ref={canvasRef}
        className="minimap"
        width={W}
        height={H}
        onClick={jump}
        title="Minimap — click to jump"
      />
    </div>
  );
}
