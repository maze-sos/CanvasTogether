import { useStore } from "../store";
import {
  deleteObjects,
  maxZ,
  updateMany,
  type CanvasObj,
} from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";

const FILLS = [
  "#fde68a",
  "#fca5a5",
  "#93c5fd",
  "#86efac",
  "#f9a8d4",
  "#c4b5fd",
  "#fdba74",
  "#e5e7eb",
  "#111827",
  "#ffffff",
];

const STROKES = [
  "#111827",
  "#f9fafb",
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "transparent",
];

interface Props {
  conn: RoomConnection;
  objects: CanvasObj[];
}

export function StylePanel({ conn, objects }: Props) {
  const { selection, setSelection } = useStore();
  const selected = objects.filter((o) => selection.includes(o.id));
  if (selected.length === 0) return null;
  const first = selected[0];

  type Patch = Partial<Omit<CanvasObj, "id" | "text">>;

  const patchAll = (patch: Patch) => {
    const patches: Record<string, Patch> = {};
    for (const o of selected) patches[o.id] = patch;
    updateMany(conn.doc, conn.objects, patches);
  };

  const bringToFront = () => {
    let z = maxZ(conn.objects);
    const patches: Record<string, Patch> = {};
    for (const o of selected) patches[o.id] = { z: ++z };
    updateMany(conn.doc, conn.objects, patches);
  };

  const sendToBack = () => {
    let minZ = Infinity;
    for (const o of objects) minZ = Math.min(minZ, o.z);
    const patches: Record<string, Patch> = {};
    let z = minZ - selected.length;
    for (const o of selected) patches[o.id] = { z: z++ };
    updateMany(conn.doc, conn.objects, patches);
  };

  const hasText = selected.some(
    (o) => o.type === "text" || o.type === "sticky",
  );
  const hasShape = selected.some((o) => o.type === "shape");
  const physicsable = selected.filter((o) => o.type !== "audio");

  return (
    <div className="style-panel">
      <div>
        <div className="sp-label">Fill</div>
        <div className="sp-row">
          {FILLS.map((c) => (
            <button
              key={c}
              className={`swatch ${first.fill === c ? "active" : ""}`}
              style={{ background: c }}
              title={c}
              onClick={() => patchAll({ fill: c })}
            />
          ))}
        </div>
      </div>
      {hasShape && (
        <div>
          <div className="sp-label">Stroke</div>
          <div className="sp-row">
            {STROKES.map((c) => (
              <button
                key={c}
                className={`swatch ${first.stroke === c ? "active" : ""}`}
                style={
                  c === "transparent"
                    ? {
                        background:
                          "linear-gradient(135deg, transparent 44%, #ef4444 46%, #ef4444 54%, transparent 56%)",
                      }
                    : { background: c }
                }
                title={c === "transparent" ? "No stroke" : c}
                onClick={() => patchAll({ stroke: c })}
              />
            ))}
          </div>
        </div>
      )}
      {hasText && (
        <div>
          <div className="sp-label">Font size</div>
          <div className="sp-row">
            <input
              type="range"
              min={10}
              max={72}
              value={first.fontSize}
              style={{ flex: 1 }}
              onChange={(e) => patchAll({ fontSize: Number(e.target.value) })}
            />
            <span>{first.fontSize}px</span>
          </div>
        </div>
      )}
      {physicsable.length > 0 && (
        <div className="sp-row">
          <label className="physics-toggle">
            <input
              type="checkbox"
              checked={selected.every((o) => o.physics)}
              onChange={(e) => patchAll({ physics: e.target.checked })}
            />
            Physics body <span className="hint">(throw · attract · repel)</span>
          </label>
        </div>
      )}
      <div className="sp-row">
        <button className="btn" onClick={bringToFront}>
          To front
        </button>
        <button className="btn" onClick={sendToBack}>
          To back
        </button>
        <button
          className="btn danger"
          onClick={() => {
            deleteObjects(conn.doc, conn.objects, selection);
            setSelection([]);
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
