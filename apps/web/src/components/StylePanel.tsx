import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import {
  bringToFront,
  deleteObjects,
  objectLabel,
  sendToBack,
  updateMany,
  withGroupsResolved,
  type CanvasObj,
} from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";
import { uploadImageFile } from "../lib/media";
import { IconCrop, IconLayers, IconImage, IconTrash } from "./icons";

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
  slug: string;
  shareToken?: string;
}

type Patch = Partial<Omit<CanvasObj, "id" | "text">>;

export function StylePanel({ conn, objects, slug, shareToken }: Props) {
  const selection = useStore((s) => s.selection);
  const setSelection = useStore((s) => s.setSelection);
  const showToast = useStore((s) => s.showToast);
  const selected = objects.filter((o) => selection.includes(o.id));
  const first = selected[0];
  const [name, setName] = useState(first?.name ?? "");
  const replaceRef = useRef<HTMLInputElement>(null);

  // Follow the selection, but don't stomp what is being typed right now.
  useEffect(() => {
    setName(first?.name ?? "");
  }, [first?.id, first?.name]);

  if (selected.length === 0 || !first) return null;

  const patchAll = (patch: Patch) => {
    const patches: Record<string, Patch> = {};
    for (const o of selected) patches[o.id] = patch;
    updateMany(conn.doc, conn.objects, patches);
  };

  const hasText = selected.some(
    (o) => o.type === "text" || o.type === "sticky",
  );
  const hasShape = selected.some((o) => o.type === "shape");
  const images = selected.filter((o) => o.type === "image");
  const physicsable = selected.filter(
    (o) => o.type !== "audio" && o.type !== "group",
  );
  const single = selected.length === 1;

  const replaceImage = async (file: File) => {
    try {
      showToast("Replacing image…");
      const { url, w, h } = await uploadImageFile(file, slug, shareToken);
      const scale = Math.min(1, Math.max(first.w, first.h) / Math.max(w, h));
      patchAll({
        url,
        w: Math.round(w * scale),
        h: Math.round(h * scale),
        // The old crop refers to the old image's pixels.
        cropX: 0,
        cropY: 0,
        cropW: 0,
        cropH: 0,
      });
      showToast("Image replaced", "success");
    } catch (err) {
      showToast(`Replace failed — ${(err as Error).message}`, "error");
    }
  };

  return (
    <div className="style-panel">
      <div className="sp-head">
        <input
          className="sp-name"
          value={name}
          placeholder={
            single ? objectLabel(first) : `${selected.length} objects`
          }
          disabled={!single}
          maxLength={60}
          aria-label="Object name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => patchAll({ name: name.trim() })}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            e.stopPropagation(); // don't trigger canvas shortcuts while typing
          }}
        />
      </div>

      {/* Fill does nothing for images, audio cards or groups — showing a colour
          picker that has no effect is worse than showing nothing. */}
      {(hasShape || hasText) && (
        <div>
          <div className="sp-label">Fill</div>
          <div className="sp-row wrap">
            {FILLS.map((c) => (
              <button
                key={c}
                className={`swatch ${first.fill === c ? "active" : ""}`}
                style={{ background: c }}
                title={c}
                aria-label={`Fill ${c}`}
                aria-pressed={first.fill === c}
                onClick={() => patchAll({ fill: c })}
              />
            ))}
          </div>
        </div>
      )}

      {hasShape && (
        <div>
          <div className="sp-label">Stroke</div>
          <div className="sp-row wrap">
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
                aria-label={c === "transparent" ? "No stroke" : `Stroke ${c}`}
                aria-pressed={first.stroke === c}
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
              aria-label="Font size"
              onChange={(e) => patchAll({ fontSize: Number(e.target.value) })}
            />
            <span className="sp-value">{first.fontSize}px</span>
          </div>
        </div>
      )}

      {images.length > 0 && (
        <>
          <div>
            <div className="sp-label">Image</div>
            <div className="sp-row">
              <label className="sp-check">
                <input
                  type="checkbox"
                  checked={selected.every((o) => o.keepRatio)}
                  onChange={(e) => patchAll({ keepRatio: e.target.checked })}
                />
                Lock aspect ratio
              </label>
            </div>
            <div className="sp-row">
              <button
                className="btn"
                onClick={() => replaceRef.current?.click()}
                title="Swap in a different image, keeping position and size"
              >
                <IconImage size={14} /> Replace
              </button>
              <button
                className="btn"
                disabled={!single}
                title={
                  first.cropW > 0
                    ? "Remove the crop"
                    : "Crop to the middle half of the image"
                }
                onClick={() => {
                  if (first.cropW > 0) {
                    patchAll({ cropX: 0, cropY: 0, cropW: 0, cropH: 0 });
                  } else {
                    // A visible starting crop the user can then adjust — the
                    // handles resize the frame, not the source pixels.
                    patchAll({
                      cropX: 0,
                      cropY: 0,
                      cropW: Math.round(first.w),
                      cropH: Math.round(first.h * 0.75),
                    });
                  }
                }}
              >
                <IconCrop size={14} /> {first.cropW > 0 ? "Uncrop" : "Crop"}
              </button>
              <input
                ref={replaceRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void replaceImage(f);
                }}
              />
            </div>
          </div>

          <div>
            <div className="sp-label">Adjust</div>
            <div className="sp-row">
              <span className="sp-mini">Bright</span>
              <input
                type="range"
                min={-0.5}
                max={0.5}
                step={0.05}
                value={first.brightness}
                style={{ flex: 1 }}
                aria-label="Brightness"
                onChange={(e) =>
                  patchAll({ brightness: Number(e.target.value) })
                }
              />
            </div>
            <div className="sp-row">
              <span className="sp-mini">Contrast</span>
              <input
                type="range"
                min={-50}
                max={50}
                step={5}
                value={first.contrast}
                style={{ flex: 1 }}
                aria-label="Contrast"
                onChange={(e) => patchAll({ contrast: Number(e.target.value) })}
              />
            </div>
            <div className="sp-row">
              <label className="sp-check">
                <input
                  type="checkbox"
                  checked={first.grayscale > 0}
                  onChange={(e) =>
                    patchAll({ grayscale: e.target.checked ? 1 : 0 })
                  }
                />
                Black and white
              </label>
            </div>
          </div>
        </>
      )}

      <div>
        <div className="sp-label">Opacity</div>
        <div className="sp-row">
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={first.opacity}
            style={{ flex: 1 }}
            aria-label="Opacity"
            onChange={(e) => patchAll({ opacity: Number(e.target.value) })}
          />
          <span className="sp-value">{Math.round(first.opacity * 100)}%</span>
        </div>
      </div>

      {physicsable.length > 0 && (
        <div className="sp-row">
          <label
            className="sp-check"
            title="Give this object mass so it can be thrown, attracted and repelled"
          >
            <input
              type="checkbox"
              checked={selected.every((o) => o.physics)}
              onChange={(e) => patchAll({ physics: e.target.checked })}
            />
            Physics body
          </label>
        </div>
      )}

      <div className="sp-actions">
        <div className="sp-group" role="group" aria-label="Arrange">
          <button
            className="btn"
            onClick={() => bringToFront(conn.doc, conn.objects, selection)}
            title="Bring to front"
          >
            <IconLayers size={14} /> Front
          </button>
          <button
            className="btn"
            onClick={() => sendToBack(conn.doc, conn.objects, selection)}
            title="Send to back"
          >
            Back
          </button>
        </div>
        <button
          className="btn icon-only danger"
          title="Delete selection"
          aria-label="Delete selection"
          onClick={() => {
            deleteObjects(
              conn.doc,
              conn.objects,
              withGroupsResolved(conn.objects, selection),
            );
            setSelection([]);
          }}
        >
          <IconTrash size={14} />
        </button>
      </div>
    </div>
  );
}
