import { useRef, useState, type ComponentType } from "react";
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
  IconEllipse,
  IconForce,
  IconImage,
  IconMic,
  IconPan,
  IconPhysics,
  IconRect,
  IconSelect,
  IconSticky,
  IconStop,
  IconText,
  IconTriangle,
} from "./icons";

const TOOLS: Array<{
  id: Tool;
  Icon: ComponentType<{ size?: number }>;
  label: string;
  key?: string;
}> = [
  { id: "select", Icon: IconSelect, label: "Select / move", key: "V" },
  { id: "pan", Icon: IconPan, label: "Pan", key: "H" },
  { id: "rect", Icon: IconRect, label: "Rectangle", key: "R" },
  { id: "ellipse", Icon: IconEllipse, label: "Ellipse", key: "O" },
  { id: "triangle", Icon: IconTriangle, label: "Triangle" },
  { id: "text", Icon: IconText, label: "Text", key: "T" },
  { id: "sticky", Icon: IconSticky, label: "Sticky note", key: "S" },
  { id: "physics", Icon: IconPhysics, label: "Throw (physics)", key: "P" },
  {
    id: "force",
    Icon: IconForce,
    label: "Attract — hold Shift to repel",
    key: "F",
  },
];

interface Props {
  conn: RoomConnection;
  slug: string;
  /** Passed through to uploads so share-link editors can attach media. */
  shareToken?: string;
}

export function Toolbar({ conn, slug, shareToken }: Props) {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const viewport = useStore((s) => s.viewport);
  const showToast = useStore((s) => s.showToast);
  const setSelection = useStore((s) => s.setSelection);
  const fileRef = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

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
    <div className="toolbar" role="toolbar" aria-label="Canvas tools">
      {TOOLS.map(({ id, Icon, label, key }) => (
        <button
          key={id}
          className={`tool-btn ${tool === id ? "active" : ""}`}
          data-tip={label}
          aria-label={label}
          onClick={() => setTool(id)}
        >
          <Icon size={19} />
          {key && <span className="tool-key">{key}</span>}
        </button>
      ))}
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
