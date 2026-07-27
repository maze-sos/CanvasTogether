import { textDiff } from "@rcic/shared";
import { useEffect, useRef, useState } from "react";
import { toScreen, useStore } from "../store";
import { getYText, tx, type CanvasObj } from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";

interface Props {
  conn: RoomConnection;
  obj: CanvasObj;
}

/**
 * Konva cannot edit text — this DOM textarea overlays the node and commits
 * granular diffs into the object's Y.Text, so two people can edit the same
 * note at once and both can Ctrl+Z their own changes.
 */
export function TextEditOverlay({ conn, obj }: Props) {
  const viewport = useStore((s) => s.viewport);
  const setEditingId = useStore((s) => s.setEditingId);
  const ref = useRef<HTMLTextAreaElement>(null);
  const ytext = getYText(conn.objects, obj.id);
  const [value, setValue] = useState(ytext?.toString() ?? "");

  // Remote edits land in the textarea while we type (best-effort caret keep).
  useEffect(() => {
    if (!ytext) return;
    const observer = () => {
      const next = ytext.toString();
      setValue((prev) => {
        if (prev === next) return prev;
        const el = ref.current;
        if (el && document.activeElement === el) {
          const pos = el.selectionStart;
          requestAnimationFrame(() => el.setSelectionRange(pos, pos));
        }
        return next;
      });
    };
    ytext.observe(observer);
    return () => ytext.unobserve(observer);
  }, [ytext]);

  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);

  const commit = (next: string) => {
    if (!ytext) return;
    const d = textDiff(ytext.toString(), next);
    if (!d) return;
    tx(conn.doc, () => {
      if (d.remove > 0) ytext.delete(d.index, d.remove);
      if (d.insert) ytext.insert(d.index, d.insert);
    });
  };

  const pos = toScreen(viewport, obj.x, obj.y);
  const pad = obj.type === "sticky" ? 10 * viewport.scale : 0;

  return (
    <textarea
      ref={ref}
      className="text-edit-overlay"
      value={value}
      spellCheck={false}
      onChange={(e) => {
        setValue(e.target.value);
        commit(e.target.value);
      }}
      onBlur={() => setEditingId(null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && (e.metaKey || e.ctrlKey))
        ) {
          setEditingId(null);
        }
      }}
      style={{
        position: "absolute",
        left: pos.x + pad,
        top: pos.y + pad,
        width: Math.max(60, obj.w * viewport.scale - pad * 2),
        height: Math.max(34, obj.h * viewport.scale - pad * 2),
        fontSize: obj.fontSize * viewport.scale,
        lineHeight: 1.25,
        transform: `rotate(${obj.rotation}deg)`,
        transformOrigin: "top left",
        background: obj.type === "sticky" ? obj.fill : "rgba(15,17,23,0.85)",
        color: obj.type === "sticky" ? "#111827" : "#f9fafb",
        border: "1.5px solid #60a5fa",
        borderRadius: 4,
        outline: "none",
        resize: "none",
        padding: 2,
        fontFamily: `${obj.fontFamily}, Outfit, system-ui, sans-serif`,
        fontWeight: obj.bold ? 700 : 400,
        fontStyle: obj.italic ? "italic" : "normal",
        textDecoration: obj.underline ? "underline" : "none",
        textAlign: obj.textAlign,
        zIndex: 20,
      }}
    />
  );
}
