import type { CanvasObj } from "../yjs/objects";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  );
}

/** Loose bbox that stays valid under rotation (half-diagonal inflation). */
export function looseBounds(o: CanvasObj): Rect {
  const half = Math.hypot(o.w, o.h) / 2;
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  return { x: cx - half, y: cy - half, w: half * 2, h: half * 2 };
}

export function contentBounds(objs: CanvasObj[]): Rect | null {
  if (objs.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of objs) {
    const b = looseBounds(o);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function inflate(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

/**
 * True world-space center of a rotated object. Konva rotates each object's
 * Group around its (x, y) top-left, not its center, so the center itself
 * moves as rotation changes — needed for connector-line endpoints to land on
 * the object rather than drift off as it spins.
 */
export function rotatedCenter(o: {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}): { x: number; y: number } {
  const rad = (o.rotation * Math.PI) / 180;
  const hw = o.w / 2;
  const hh = o.h / 2;
  return {
    x: o.x + hw * Math.cos(rad) - hh * Math.sin(rad),
    y: o.y + hw * Math.sin(rad) + hh * Math.cos(rad),
  };
}
