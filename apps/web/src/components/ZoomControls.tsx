import { contentBounds, inflate } from "../canvas/geometry";
import { useStore } from "../store";
import type { CanvasObj } from "../yjs/objects";
import { IconFit, IconMinus, IconPlus } from "./icons";

const MIN_SCALE = 0.05;
const MAX_SCALE = 4;

export function ZoomControls({ objects }: { objects: CanvasObj[] }) {
  const viewport = useStore((s) => s.viewport);
  const setViewport = useStore((s) => s.setViewport);
  const setFollow = useStore((s) => s.setFollow);

  const zoomTo = (scale: number) => {
    const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
    // Keep the screen centre fixed while zooming.
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const wx = (cx - viewport.x) / viewport.scale;
    const wy = (cy - viewport.y) / viewport.scale;
    setFollow(null);
    setViewport({ x: cx - wx * s, y: cy - wy * s, scale: s });
  };

  const fit = () => {
    const b = contentBounds(objects);
    if (!b) {
      zoomTo(1);
      return;
    }
    const ib = inflate(b, 80);
    const scale = Math.min(
      MAX_SCALE,
      Math.max(
        MIN_SCALE,
        Math.min(window.innerWidth / ib.w, (window.innerHeight - 60) / ib.h, 1),
      ),
    );
    setFollow(null);
    setViewport({
      x: window.innerWidth / 2 - (ib.x + ib.w / 2) * scale,
      y: (window.innerHeight + 52) / 2 - (ib.y + ib.h / 2) * scale,
      scale,
    });
  };

  return (
    <div className="zoombar" role="group" aria-label="Zoom">
      <button
        onClick={() => zoomTo(viewport.scale / 1.25)}
        aria-label="Zoom out"
      >
        <IconMinus size={15} />
      </button>
      <button
        className="zoom-label"
        onClick={() => zoomTo(1)}
        title="Reset zoom to 100%"
      >
        {Math.round(viewport.scale * 100)}%
      </button>
      <button
        onClick={() => zoomTo(viewport.scale * 1.25)}
        aria-label="Zoom in"
      >
        <IconPlus size={15} />
      </button>
      <button onClick={fit} title="Fit content" aria-label="Fit content">
        <IconFit size={15} />
      </button>
    </div>
  );
}
