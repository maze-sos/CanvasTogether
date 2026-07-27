import { useEffect, useRef, useState, type ComponentType } from "react";
import {
  pickMimeForRecorder,
  uploadAudioBlob,
  uploadImageFile,
} from "../lib/media";
import { getUser } from "../lib/session";
import { toWorld, useStore, type Tool } from "../store";
import { createObject } from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";
import {
  IconArrow,
  IconComment,
  IconConnector,
  IconEllipse,
  IconForce,
  IconImage,
  IconLayers,
  IconLine,
  IconMic,
  IconPan,
  IconPhysics,
  IconPolygon,
  IconRect,
  IconSelect,
  IconStar,
  IconSticky,
  IconStop,
  IconText,
  IconThought,
  IconTriangle,
} from "./icons";

const TOOLS: Array<{
  id: Tool;
  Icon: ComponentType<{ size?: number }>;
  label: string;
  key?: string;
  /** Tools with a variant picker — clicking opens the flyout instead of drawing immediately. */
  flyout?: "line" | "polygon" | "star";
}> = [
  { id: "select", Icon: IconSelect, label: "Select / move", key: "V" },
  { id: "pan", Icon: IconPan, label: "Pan", key: "H" },
  { id: "rect", Icon: IconRect, label: "Rectangle", key: "R" },
  { id: "ellipse", Icon: IconEllipse, label: "Ellipse", key: "O" },
  { id: "triangle", Icon: IconTriangle, label: "Triangle" },
  {
    id: "polygon",
    Icon: IconPolygon,
    label: "Polygon — pick side count",
    flyout: "polygon",
  },
  {
    id: "star",
    Icon: IconStar,
    label: "Star — pick point count",
    flyout: "star",
  },
  {
    id: "line",
    Icon: IconLine,
    label: "Line — straight or connector",
    flyout: "line",
  },
  { id: "arrow", Icon: IconArrow, label: "Arrow" },
  { id: "text", Icon: IconText, label: "Text", key: "T" },
  { id: "sticky", Icon: IconSticky, label: "Sticky note", key: "S" },
  { id: "section", Icon: IconLayers, label: "Section (container)", key: "N" },
  { id: "physics", Icon: IconPhysics, label: "Throw (physics)", key: "P" },
  {
    id: "force",
    Icon: IconForce,
    label: "Attract — hold Shift to repel",
    key: "F",
  },
  {
    id: "thought",
    Icon: IconThought,
    label: "Post a thought — visible near your cursor for a minute",
  },
  {
    id: "comment",
    Icon: IconComment,
    label: "Comment — click the canvas to pin one",
  },
];

const SIDE_COUNTS = [3, 4, 5, 6, 8, 10, 12];

interface Props {
  conn: RoomConnection;
  slug: string;
  /** Passed through to uploads so share-link editors can attach media. */
  shareToken?: string;
}

export function Toolbar({ conn, slug, shareToken }: Props) {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const pendingShape = useStore((s) => s.pendingShape);
  const setPendingShape = useStore((s) => s.setPendingShape);
  const viewport = useStore((s) => s.viewport);
  const showToast = useStore((s) => s.showToast);
  const setSelection = useStore((s) => s.setSelection);
  const fileRef = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [flyoutOpen, setFlyoutOpen] = useState<
    "line" | "polygon" | "star" | null
  >(null);
  const toolsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!flyoutOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!toolsRef.current?.contains(e.target as Node)) setFlyoutOpen(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [flyoutOpen]);

  const viewportCenter = () => {
    return toWorld(viewport, window.innerWidth / 2, window.innerHeight / 2);
  };

  const insertImage = async (file: File) => {
    try {
      showToast("Uploading image…");
      const { url, w, h } = await uploadImageFile(file, slug, shareToken);
      const c = viewportCenter();
      const scale = Math.min(1, 480 / Math.max(w, h));
      const id = createObject(conn.doc, conn.objects, {
        type: "image",
        url,
        x: c.x - (w * scale) / 2,
        y: c.y - (h * scale) / 2,
        w: Math.round(w * scale),
        h: Math.round(h * scale),
        cornerRadius: 0,
        createdBy: getUser()?.id ?? "",
      });
      if (id) setSelection([id]);
      showToast("Image added");
    } catch (err) {
      showToast(`Image upload failed — ${(err as Error).message}. Try again.`);
    }
  };

  const toggleRecord = async () => {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickMimeForRecorder();
      const rec = new MediaRecorder(
        stream,
        mime ? { mimeType: mime } : undefined,
      );
      chunks.current = [];
      rec.ondataavailable = (e) => chunks.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunks.current, {
          type: rec.mimeType || "audio/webm",
        });
        try {
          showToast("Uploading voice note…");
          const url = await uploadAudioBlob(blob, slug, shareToken);
          const c = viewportCenter();
          createObject(conn.doc, conn.objects, {
            type: "audio",
            url,
            x: c.x - 110,
            y: c.y - 32,
            w: 220,
            h: 64,
            createdBy: getUser()?.id ?? "",
          });
          showToast("Voice note added");
        } catch (err) {
          showToast(`Audio upload failed — ${(err as Error).message}`);
        }
      };
      rec.start();
      recorder.current = rec;
      setRecording(true);
      showToast("Recording… press stop when you're done");
    } catch {
      showToast(
        "Microphone unavailable or permission denied — playback still works",
      );
    }
  };

  return (
    <div
      className="toolbar"
      role="toolbar"
      aria-label="Canvas tools"
      ref={toolsRef}
    >
      {TOOLS.map(({ id, Icon, label, key, flyout }) => {
        const active = tool === id || (id === "line" && tool === "connector");
        return (
          <div className="tool-wrap" key={id}>
            <button
              className={`tool-btn ${active ? "active" : ""}`}
              data-tip={label}
              aria-label={label}
              aria-haspopup={flyout ? "menu" : undefined}
              aria-expanded={flyout ? flyoutOpen === flyout : undefined}
              onClick={() => {
                if (flyout) {
                  setFlyoutOpen(flyoutOpen === flyout ? null : flyout);
                } else {
                  setTool(id);
                }
              }}
            >
              <Icon size={19} />
              {key && <span className="tool-key">{key}</span>}
              {flyout && <span className="tool-flyout-dot" />}
            </button>
            {flyout === "line" && flyoutOpen === "line" && (
              <div className="tool-flyout" role="menu">
                <button
                  role="menuitem"
                  className={tool === "line" ? "active" : ""}
                  onClick={() => {
                    setPendingShape({ dash: "solid" });
                    setTool("line");
                    setFlyoutOpen(null);
                  }}
                >
                  <IconLine size={16} /> Straight — solid
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setPendingShape({ dash: "dashed" });
                    setTool("line");
                    setFlyoutOpen(null);
                  }}
                >
                  <IconLine size={16} /> Straight — dashed
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setPendingShape({ dash: "dotted" });
                    setTool("line");
                    setFlyoutOpen(null);
                  }}
                >
                  <IconLine size={16} /> Straight — dotted
                </button>
                <div className="menu-sep" />
                <button
                  role="menuitem"
                  className={tool === "connector" ? "active" : ""}
                  onClick={() => {
                    setTool("connector");
                    setFlyoutOpen(null);
                  }}
                >
                  <IconConnector size={16} /> Connector — drag between two
                  objects
                </button>
              </div>
            )}
            {(flyout === "polygon" || flyout === "star") &&
              flyoutOpen === flyout && (
                <div className="tool-flyout tool-flyout-steps" role="menu">
                  <div className="tool-flyout-label">
                    {flyout === "polygon" ? "Sides" : "Points"}
                  </div>
                  <div className="tool-flyout-pills">
                    {SIDE_COUNTS.map((n) => (
                      <button
                        key={n}
                        role="menuitem"
                        className={
                          (flyout === "polygon"
                            ? pendingShape.sides
                            : pendingShape.starPoints) === n
                            ? "active"
                            : ""
                        }
                        onClick={() => {
                          setPendingShape(
                            flyout === "polygon"
                              ? { sides: n }
                              : { starPoints: n },
                          );
                          setTool(flyout);
                          setFlyoutOpen(null);
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </div>
        );
      })}
      <div className="toolbar-sep" />
      <button
        className="tool-btn"
        data-tip="Insert image"
        aria-label="Insert image"
        onClick={() => fileRef.current?.click()}
      >
        <IconImage size={19} />
      </button>
      <button
        className={`tool-btn ${recording ? "recording" : ""}`}
        data-tip={recording ? "Stop recording" : "Record voice note"}
        aria-label={recording ? "Stop recording" : "Record voice note"}
        onClick={() => void toggleRecord()}
      >
        {recording ? <IconStop size={19} /> : <IconMic size={19} />}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void insertImage(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
