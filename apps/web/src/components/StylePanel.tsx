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
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignObjBottom,
  IconAlignObjCenterH,
  IconAlignObjLeft,
  IconAlignObjMiddleV,
  IconAlignObjRight,
  IconAlignObjTop,
  IconAlignRight,
  IconBold,
  IconCrop,
  IconItalic,
  IconLayers,
  IconImage,
  IconTrash,
  IconUnderline,
} from "./icons";

type AlignMode = "left" | "centerH" | "right" | "top" | "middleV" | "bottom";

const FONT_FAMILIES = [
  "Outfit",
  "Inter",
  "JetBrains Mono",
  "Georgia",
  "Comic Sans MS",
];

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
  "#f9a8d4",
  "#fdba74",
  "transparent",
];

const SHADOW_COLORS = ["#000000", "#1e293b", "#6d8dfa", "#8b5cf6", "#ef4444"];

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
  const [showCropModal, setShowCropModal] = useState(false);
  const [cropInputs, setCropInputs] = useState({ x: 0, y: 0, w: 100, h: 100 });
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
  const roundable = selected.filter(
    (o) => o.type === "sticky" || (o.type === "shape" && o.shape === "rect"),
  );
  const images = selected.filter((o) => o.type === "image");
  const physicsable = selected.filter(
    (o) => o.type !== "audio" && o.type !== "group",
  );
  const single = selected.length === 1;
  // A group's own x/y/w/h are just OBJECT_DEFAULTS filler — it has no real
  // geometry of its own, so aligning "on" a group would align to garbage.
  const alignable = selected.filter((o) => o.type !== "group" && !o.locked);

  const alignSelection = (mode: AlignMode) => {
    if (alignable.length < 2) return;
    const minX = Math.min(...alignable.map((o) => o.x));
    const maxX = Math.max(...alignable.map((o) => o.x + o.w));
    const minY = Math.min(...alignable.map((o) => o.y));
    const maxY = Math.max(...alignable.map((o) => o.y + o.h));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const patches: Record<string, Patch> = {};
    for (const o of alignable) {
      switch (mode) {
        case "left":
          patches[o.id] = { x: minX };
          break;
        case "right":
          patches[o.id] = { x: maxX - o.w };
          break;
        case "centerH":
          patches[o.id] = { x: centerX - o.w / 2 };
          break;
        case "top":
          patches[o.id] = { y: minY };
          break;
        case "bottom":
          patches[o.id] = { y: maxY - o.h };
          break;
        case "middleV":
          patches[o.id] = { y: centerY - o.h / 2 };
          break;
      }
    }
    updateMany(conn.doc, conn.objects, patches);
  };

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

  const openCropModal = () => {
    if (!first) return;
    setCropInputs({
      x: first.cropX || 0,
      y: first.cropY || 0,
      w: first.cropW || Math.round(first.w),
      h: first.cropH || Math.round(first.h),
    });
    setShowCropModal(true);
  };

  const applyCrop = () => {
    patchAll({
      cropX: Math.max(0, cropInputs.x),
      cropY: Math.max(0, cropInputs.y),
      cropW: Math.max(10, cropInputs.w),
      cropH: Math.max(10, cropInputs.h),
    });
    setShowCropModal(false);
    showToast("Crop applied", "success");
  };

  const resetCrop = () => {
    patchAll({ cropX: 0, cropY: 0, cropW: 0, cropH: 0 });
    setShowCropModal(false);
    showToast("Crop removed");
  };

  return (
    <>
      {showCropModal && first && (
        <div className="modal-backdrop" onClick={() => setShowCropModal(false)}>
          <div className="crop-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Custom Image Crop</h3>
            <p className="muted">Specify custom bounding box for cropping</p>
            <div className="crop-grid">
              <label>
                <span>Offset X (px)</span>
                <input
                  type="number"
                  value={cropInputs.x}
                  onChange={(e) =>
                    setCropInputs({ ...cropInputs, x: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                <span>Offset Y (px)</span>
                <input
                  type="number"
                  value={cropInputs.y}
                  onChange={(e) =>
                    setCropInputs({ ...cropInputs, y: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                <span>Crop Width (px)</span>
                <input
                  type="number"
                  value={cropInputs.w}
                  onChange={(e) =>
                    setCropInputs({ ...cropInputs, w: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                <span>Crop Height (px)</span>
                <input
                  type="number"
                  value={cropInputs.h}
                  onChange={(e) =>
                    setCropInputs({ ...cropInputs, h: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <div className="crop-actions">
              <button className="btn ghost" onClick={resetCrop}>
                Reset Crop
              </button>
              <button className="btn primary" onClick={applyCrop}>
                Apply Crop
              </button>
            </div>
          </div>
        </div>
      )}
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
              e.stopPropagation();
            }}
          />
        </div>

        {(hasShape || hasText) && (
          <div className="sp-section">
            <div className="sp-label">Fill</div>
            <div className="sp-swatches-grid">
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
          <div className="sp-section">
            <div className="sp-label">Stroke</div>
            <div className="sp-swatches-grid">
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

        {hasShape && (
          <div className="sp-section">
            <div className="sp-label">Stroke width</div>
            <div className="sp-row">
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={first.strokeWidth}
                style={{ flex: 1 }}
                aria-label="Stroke width"
                onChange={(e) =>
                  patchAll({ strokeWidth: Number(e.target.value) })
                }
              />
              <span className="sp-value">{first.strokeWidth}px</span>
            </div>
            <div className="sp-row">
              <select
                className="sp-select"
                aria-label="Stroke style"
                value={first.dash}
                onChange={(e) =>
                  patchAll({ dash: e.target.value as CanvasObj["dash"] })
                }
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="dotted">Dotted</option>
              </select>
            </div>
          </div>
        )}

        {roundable.length > 0 && (
          <div className="sp-section">
            <div className="sp-label">Corner radius</div>
            <div className="sp-row">
              <input
                type="range"
                min={0}
                max={Math.min(first.w, first.h) / 2}
                step={1}
                value={Math.min(first.cornerRadius, first.w / 2, first.h / 2)}
                style={{ flex: 1 }}
                aria-label="Corner radius"
                onChange={(e) =>
                  patchAll({ cornerRadius: Number(e.target.value) })
                }
              />
              <span className="sp-value">
                {Math.round(first.cornerRadius)}px
              </span>
            </div>
          </div>
        )}

        {hasShape && (
          <div className="sp-section">
            <div className="sp-row">
              <label className="sp-check">
                <input
                  type="checkbox"
                  checked={selected.every((o) => o.shadow)}
                  onChange={(e) => patchAll({ shadow: e.target.checked })}
                />
                Shadow
              </label>
            </div>
            {first.shadow && (
              <>
                <div className="sp-row">
                  <span className="sp-mini">Blur</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={first.shadowBlur}
                    style={{ flex: 1 }}
                    aria-label="Shadow blur"
                    onChange={(e) =>
                      patchAll({ shadowBlur: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="sp-swatches-grid">
                  {SHADOW_COLORS.map((c) => (
                    <button
                      key={c}
                      className={`swatch ${first.shadowColor === c ? "active" : ""}`}
                      style={{ background: c }}
                      title={c}
                      aria-label={`Shadow color ${c}`}
                      aria-pressed={first.shadowColor === c}
                      onClick={() => patchAll({ shadowColor: c })}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {hasText && (
          <div className="sp-section">
            <div className="sp-label">Text</div>
            <div className="sp-row">
              <select
                className="sp-select"
                aria-label="Font family"
                value={first.fontFamily}
                onChange={(e) => patchAll({ fontFamily: e.target.value })}
              >
                {FONT_FAMILIES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div className="sp-row" role="group" aria-label="Text formatting">
              <button
                className={`btn icon-only ${first.bold ? "active" : ""}`}
                aria-pressed={first.bold}
                title="Bold"
                onClick={() => patchAll({ bold: !first.bold })}
              >
                <IconBold size={14} />
              </button>
              <button
                className={`btn icon-only ${first.italic ? "active" : ""}`}
                aria-pressed={first.italic}
                title="Italic"
                onClick={() => patchAll({ italic: !first.italic })}
              >
                <IconItalic size={14} />
              </button>
              <button
                className={`btn icon-only ${first.underline ? "active" : ""}`}
                aria-pressed={first.underline}
                title="Underline"
                onClick={() => patchAll({ underline: !first.underline })}
              >
                <IconUnderline size={14} />
              </button>
              <span style={{ flex: 1 }} />
              <button
                className={`btn icon-only ${first.textAlign === "left" ? "active" : ""}`}
                aria-pressed={first.textAlign === "left"}
                title="Align left"
                onClick={() => patchAll({ textAlign: "left" })}
              >
                <IconAlignLeft size={14} />
              </button>
              <button
                className={`btn icon-only ${first.textAlign === "center" ? "active" : ""}`}
                aria-pressed={first.textAlign === "center"}
                title="Align center"
                onClick={() => patchAll({ textAlign: "center" })}
              >
                <IconAlignCenter size={14} />
              </button>
              <button
                className={`btn icon-only ${first.textAlign === "right" ? "active" : ""}`}
                aria-pressed={first.textAlign === "right"}
                title="Align right"
                onClick={() => patchAll({ textAlign: "right" })}
              >
                <IconAlignRight size={14} />
              </button>
            </div>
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
                  title="Configure custom crop"
                  onClick={openCropModal}
                >
                  <IconCrop size={14} />{" "}
                  {first.cropW > 0 ? "Custom Crop…" : "Crop"}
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
                  onChange={(e) =>
                    patchAll({ contrast: Number(e.target.value) })
                  }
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
              <div className="sp-row">
                <span className="sp-mini">Corners</span>
                <input
                  type="range"
                  min={0}
                  max={Math.min(first.w, first.h) / 2}
                  step={1}
                  value={Math.min(first.cornerRadius, first.w / 2, first.h / 2)}
                  style={{ flex: 1 }}
                  aria-label="Corner radius"
                  onChange={(e) =>
                    patchAll({ cornerRadius: Number(e.target.value) })
                  }
                />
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

        {alignable.length >= 2 && (
          <div className="sp-section">
            <div className="sp-label">Align</div>
            <div
              className="sp-row"
              role="group"
              aria-label="Align horizontally"
            >
              <button
                className="btn icon-only"
                title="Align left"
                aria-label="Align left"
                onClick={() => alignSelection("left")}
              >
                <IconAlignObjLeft size={14} />
              </button>
              <button
                className="btn icon-only"
                title="Align center"
                aria-label="Align center"
                onClick={() => alignSelection("centerH")}
              >
                <IconAlignObjCenterH size={14} />
              </button>
              <button
                className="btn icon-only"
                title="Align right"
                aria-label="Align right"
                onClick={() => alignSelection("right")}
              >
                <IconAlignObjRight size={14} />
              </button>
              <button
                className="btn icon-only"
                title="Align top"
                aria-label="Align top"
                onClick={() => alignSelection("top")}
              >
                <IconAlignObjTop size={14} />
              </button>
              <button
                className="btn icon-only"
                title="Align middle"
                aria-label="Align middle"
                onClick={() => alignSelection("middleV")}
              >
                <IconAlignObjMiddleV size={14} />
              </button>
              <button
                className="btn icon-only"
                title="Align bottom"
                aria-label="Align bottom"
                onClick={() => alignSelection("bottom")}
              >
                <IconAlignObjBottom size={14} />
              </button>
            </div>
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
    </>
  );
}
