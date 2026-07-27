import { useEffect, useRef } from "react";
import type { RoomConnection } from "../yjs/room";
import {
  bringToFront,
  createObject,
  deleteObjects,
  duplicateObjects,
  groupObjects,
  sendToBack,
  ungroupObjects,
  withGroupsResolved,
  type CanvasObj,
} from "../yjs/objects";
import { getUser } from "../lib/session";
import { useStore } from "../store";

interface Props {
  x: number;
  y: number;
  worldPos: { x: number; y: number };
  conn: RoomConnection;
  objects: CanvasObj[];
  readOnly?: boolean;
  onClose: () => void;
}

// Global clipboard for copy-paste across rooms or within the room
let localClipboard: Array<Partial<CanvasObj>> = [];

export function ContextMenu({
  x,
  y,
  worldPos,
  conn,
  objects,
  readOnly = false,
  onClose,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const selection = useStore((s) => s.selection);
  const setSelection = useStore((s) => s.setSelection);
  const showToast = useStore((s) => s.showToast);

  const selectedObjects = objects.filter((o) => selection.includes(o.id));
  const hasSelection = selectedObjects.length > 0;
  const canGroup =
    !readOnly &&
    selectedObjects.filter((o) => o.type !== "group").length >= 2;

  const hasGroups =
    !readOnly &&
    selectedObjects.some(
      (o) => o.type === "group" || (o.groupId && o.groupId !== ""),
    );

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const handleCopy = () => {
    if (!hasSelection) return;
    localClipboard = selectedObjects.map((o) => ({
      type: o.type,
      shape: o.shape,
      w: o.w,
      h: o.h,
      fill: o.fill,
      stroke: o.stroke,
      fontSize: o.fontSize,
      url: o.url,
      physics: o.physics,
      name: o.name ? `${o.name} (Copy)` : "",
      text: o.text,
      keepRatio: o.keepRatio,
      opacity: o.opacity,
    }));
    showToast(`Copied ${localClipboard.length} item(s) to clipboard`);
    onClose();
  };

  const handleCut = () => {
    if (!hasSelection || readOnly) return;
    handleCopy();
    deleteObjects(
      conn.doc,
      conn.objects,
      withGroupsResolved(conn.objects, selection),
    );
    setSelection([]);
    onClose();
  };

  const handlePaste = () => {
    if (readOnly || localClipboard.length === 0) return;
    const newIds: string[] = [];
    localClipboard.forEach((item, idx) => {
      const created = createObject(conn.doc, conn.objects, {
        ...item,
        type: item.type ?? "shape",
        x: worldPos.x + idx * 20,
        y: worldPos.y + idx * 20,
        createdBy: getUser()?.id ?? "",
      });
      if (created) newIds.push(created);
    });
    if (newIds.length) setSelection(newIds);
    showToast(`Pasted ${newIds.length} item(s)`);
    onClose();
  };

  const handleDuplicate = () => {
    if (!hasSelection || readOnly) return;
    const created = duplicateObjects(conn.doc, conn.objects, selection);
    if (created.length) setSelection(created);
    onClose();
  };

  const handleGroup = () => {
    if (!canGroup || readOnly) return;
    const gid = groupObjects(
      conn.doc,
      conn.objects,
      selection,
      getUser()?.id ?? "",
    );
    if (gid) setSelection([gid]);
    onClose();
  };

  const handleUngroup = () => {
    if (!hasGroups || readOnly) return;
    const groups = [
      ...new Set(
        selectedObjects
          .map((o) => (o.type === "group" ? o.id : o.groupId))
          .filter(Boolean),
      ),
    ];
    const freed = ungroupObjects(conn.doc, conn.objects, groups);
    if (freed.length) setSelection(freed);
    onClose();
  };

  const handleCreateSection = () => {
    if (readOnly) return;
    let minX = worldPos.x - 150;
    let minY = worldPos.y - 100;
    let maxW = 340;
    let maxH = 240;

    if (hasSelection) {
      minX = Math.min(...selectedObjects.map((o) => o.x)) - 30;
      minY = Math.min(...selectedObjects.map((o) => o.y)) - 50;
      const maxX = Math.max(...selectedObjects.map((o) => o.x + o.w)) + 30;
      const maxY = Math.max(...selectedObjects.map((o) => o.y + o.h)) + 30;
      maxW = Math.max(200, maxX - minX);
      maxH = Math.max(160, maxY - minY);
    }

    const secId = createObject(conn.doc, conn.objects, {
      type: "section",
      name: "New Section",
      x: minX,
      y: minY,
      w: maxW,
      h: maxH,
      fill: "rgba(109, 141, 250, 0.08)",
      stroke: "#6d8dfa",
      createdBy: getUser()?.id ?? "",
    });

    if (secId) {
      // Put section to the back so it sits behind objects
      sendToBack(conn.doc, conn.objects, [secId]);
      setSelection([secId]);
      showToast("Section created");
    }
    onClose();
  };

  const handleDelete = () => {
    if (!hasSelection || readOnly) return;
    deleteObjects(
      conn.doc,
      conn.objects,
      withGroupsResolved(conn.objects, selection),
    );
    setSelection([]);
    onClose();
  };

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - 300) }}
    >
      {hasSelection && (
        <>
          <button onClick={handleCopy}>
            <span>Copy</span> <kbd>Ctrl+C</kbd>
          </button>
          {!readOnly && (
            <button onClick={handleCut}>
              <span>Cut</span> <kbd>Ctrl+X</kbd>
            </button>
          )}
          {!readOnly && (
            <button onClick={handleDuplicate}>
              <span>Duplicate</span> <kbd>Ctrl+D</kbd>
            </button>
          )}
          <div className="menu-sep" />
        </>
      )}

      {!readOnly && (
        <button onClick={handlePaste} disabled={localClipboard.length === 0}>
          <span>Paste</span> <kbd>Ctrl+V</kbd>
        </button>
      )}

      {!readOnly && (
        <>
          <div className="menu-sep" />
          <button onClick={handleCreateSection}>
            <span>Create Section</span>
          </button>
          {canGroup && (
            <button onClick={handleGroup}>
              <span>Group Selection</span> <kbd>Ctrl+G</kbd>
            </button>
          )}
          {hasGroups && (
            <button onClick={handleUngroup}>
              <span>Ungroup</span> <kbd>Ctrl+Shift+G</kbd>
            </button>
          )}
        </>
      )}

      {hasSelection && !readOnly && (
        <>
          <div className="menu-sep" />
          <button onClick={() => { bringToFront(conn.doc, conn.objects, selection); onClose(); }}>
            <span>Bring to Front</span>
          </button>
          <button onClick={() => { sendToBack(conn.doc, conn.objects, selection); onClose(); }}>
            <span>Send to Back</span>
          </button>
          <div className="menu-sep" />
          <button className="danger" onClick={handleDelete}>
            <span>Delete</span> <kbd>Del</kbd>
          </button>
        </>
      )}
    </div>
  );
}
