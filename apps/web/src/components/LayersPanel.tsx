import { useEffect, useMemo, useRef, useState } from "react";
import type { CanvasObj } from "../yjs/objects";
import {
  deleteObjects,
  expandSelection,
  groupMembers,
  groupObjects,
  objectLabel,
  reorderObjects,
  ungroupObjects,
  updateMany,
  updateObject,
  withGroupsResolved,
} from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";
import { getUser } from "../lib/session";
import { useStore } from "../store";
import {
  IconArrow,
  IconAudioNote,
  IconChevronDown,
  IconChevronRight,
  IconConnector,
  IconEllipse,
  IconEye,
  IconEyeOff,
  IconGroup,
  IconImage,
  IconLayers,
  IconLine,
  IconLock,
  IconPolygon,
  IconRect,
  IconStar,
  IconSticky,
  IconText,
  IconTrash,
  IconTriangle,
  IconUnlock,
} from "./icons";

interface Props {
  conn: RoomConnection;
  objects: CanvasObj[];
  readOnly: boolean;
}

/** Row model: groups own their members, everything else sits at the top level. */
interface Row {
  obj: CanvasObj;
  depth: number;
  memberIds: string[];
}

function TypeIcon({ obj }: { obj: CanvasObj }) {
  const size = 14;
  switch (obj.type) {
    case "section":
      return <IconLayers size={size} />;
    case "group":
      return <IconGroup size={size} />;
    case "sticky":
      return <IconSticky size={size} />;
    case "text":
      return <IconText size={size} />;
    case "image":
      return <IconImage size={size} />;
    case "audio":
      return <IconAudioNote size={size} />;
    default:
      switch (obj.shape) {
        case "ellipse":
          return <IconEllipse size={size} />;
        case "triangle":
          return <IconTriangle size={size} />;
        case "polygon":
          return <IconPolygon size={size} />;
        case "star":
          return <IconStar size={size} />;
        case "arrow":
          return <IconArrow size={size} />;
        case "line":
          return obj.connectTo ? (
            <IconConnector size={size} />
          ) : (
            <IconLine size={size} />
          );
        default:
          return <IconRect size={size} />;
      }
  }
}

/**
 * Figma-style object tray.
 *
 * Ordered front-to-back, which is the opposite of the render order — what is
 * drawn last is on top, and a list that reads top-down should put the topmost
 * object first.
 */
export function LayersPanel({ conn, objects, readOnly }: Props) {
  const selection = useStore((s) => s.selection);
  const setSelection = useStore((s) => s.setSelection);
  const [open, setOpen] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLUListElement>(null);

  const rows = useMemo<Row[]>(() => {
    const byGroup = new Map<string, CanvasObj[]>();
    for (const o of objects) {
      if (o.groupId) {
        const list = byGroup.get(o.groupId) ?? [];
        list.push(o);
        byGroup.set(o.groupId, list);
      }
    }
    const out: Row[] = [];
    // objects is back-to-front; the tray reads front-to-back.
    for (const o of [...objects].reverse()) {
      if (o.groupId) continue; // rendered under its group
      if (o.type === "group") {
        const members = (byGroup.get(o.id) ?? []).slice().reverse();
        out.push({ obj: o, depth: 0, memberIds: members.map((m) => m.id) });
        if (!collapsed.has(o.id)) {
          for (const m of members) {
            out.push({ obj: m, depth: 1, memberIds: [] });
          }
        }
      } else {
        out.push({ obj: o, depth: 0, memberIds: [] });
      }
    }
    return out;
  }, [objects, collapsed]);

  // Keep the selected row in view when selection changes on the canvas.
  useEffect(() => {
    if (!open || selection.length === 0) return;
    listRef.current
      ?.querySelector(`[data-row="${CSS.escape(selection[0])}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selection, open]);

  const select = (obj: CanvasObj, additive: boolean) => {
    const ids = expandSelection(conn.objects, [obj.id]);
    setSelection(
      additive
        ? [...new Set([...selection, ...ids])]
        : ids.length
          ? ids
          : [obj.id],
    );
  };

  const commitRename = (id: string) => {
    updateObject(conn.doc, conn.objects, id, { name: draft.trim() });
    setRenaming(null);
  };

  const toggleFlag = (obj: CanvasObj, key: "hidden" | "locked") => {
    const next = !obj[key];
    // Members follow their group: hiding a group has to hide what it contains,
    // since the group itself draws nothing.
    const targets =
      obj.type === "group"
        ? [obj.id, ...groupMembers(conn.objects, obj.id)]
        : [obj.id];
    updateMany(
      conn.doc,
      conn.objects,
      Object.fromEntries(targets.map((id) => [id, { [key]: next }])),
    );
    if (key === "hidden" && next) {
      setSelection(selection.filter((id) => !targets.includes(id)));
    }
  };

  const onDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    // The tray is front-to-back; dropping "before" a row means landing above it,
    // which in z terms is after it.
    const index = rows.findIndex((r) => r.obj.id === targetId);
    const below = rows[index + 1]?.obj.id ?? null;
    const moving = selection.includes(dragId) ? selection : [dragId];
    reorderObjects(conn.doc, conn.objects, moving, below);
    setDragId(null);
    setDropBefore(null);
  };

  const canGroup =
    !readOnly &&
    selection.length > 1 &&
    selection.every((id) => conn.objects.get(id)?.get("type") !== "group");
  const selectedGroups = objects
    .filter((o) => o.type === "group" && selection.includes(o.id))
    .map((o) => o.id);
  const groupsOfSelection = [
    ...new Set(
      objects
        .filter((o) => selection.includes(o.id) && o.groupId)
        .map((o) => o.groupId),
    ),
  ];
  const canUngroup =
    !readOnly && (selectedGroups.length > 0 || groupsOfSelection.length > 0);

  return (
    <aside className={`layers ${open ? "" : "collapsed"}`}>
      <button
        className="layers-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={open ? "Hide layers" : "Show layers"}
      >
        <IconLayers size={16} />
        {open && <span>Layers</span>}
        {open && <span className="layers-count">{objects.length}</span>}
      </button>

      {open && (
        <>
          <ul className="layers-list" ref={listRef}>
            {rows.length === 0 && (
              <li className="layers-empty">Nothing on the canvas yet</li>
            )}
            {rows.map(({ obj, depth, memberIds }) => {
              const active = selection.includes(obj.id);
              return (
                <li
                  key={obj.id}
                  data-row={obj.id}
                  className={`layer-row ${active ? "active" : ""} ${
                    obj.hidden ? "is-hidden" : ""
                  } ${dropBefore === obj.id ? "drop-target" : ""}`}
                  style={{ paddingLeft: 8 + depth * 16 }}
                  draggable={!readOnly && renaming !== obj.id}
                  onDragStart={() => setDragId(obj.id)}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setDropBefore(obj.id);
                  }}
                  onDragLeave={() =>
                    setDropBefore((d) => (d === obj.id ? null : d))
                  }
                  onDrop={(e) => {
                    e.preventDefault();
                    onDrop(obj.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDropBefore(null);
                  }}
                >
                  {obj.type === "group" ? (
                    <button
                      className="layer-twisty"
                      onClick={() =>
                        setCollapsed((c) => {
                          const next = new Set(c);
                          if (next.has(obj.id)) next.delete(obj.id);
                          else next.add(obj.id);
                          return next;
                        })
                      }
                      aria-label={
                        collapsed.has(obj.id)
                          ? "Expand group"
                          : "Collapse group"
                      }
                    >
                      {collapsed.has(obj.id) ? (
                        <IconChevronRight size={13} />
                      ) : (
                        <IconChevronDown size={13} />
                      )}
                    </button>
                  ) : (
                    <span className="layer-twisty" />
                  )}

                  <span className="layer-icon">
                    <TypeIcon obj={obj} />
                  </span>

                  {renaming === obj.id ? (
                    <input
                      className="layer-rename"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitRename(obj.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(obj.id);
                        if (e.key === "Escape") setRenaming(null);
                        e.stopPropagation();
                      }}
                      maxLength={60}
                      aria-label="Object name"
                    />
                  ) : (
                    <button
                      className="layer-name"
                      onClick={(e) => select(obj, e.shiftKey || e.ctrlKey)}
                      onDoubleClick={() => {
                        if (readOnly) return;
                        setDraft(obj.name);
                        setRenaming(obj.id);
                      }}
                      title={
                        readOnly
                          ? objectLabel(obj)
                          : `${objectLabel(obj)} — double-click to rename`
                      }
                    >
                      {objectLabel(obj)}
                      {obj.type === "group" && (
                        <span className="layer-sub">{memberIds.length}</span>
                      )}
                    </button>
                  )}

                  {!readOnly && (
                    <span className="layer-actions">
                      <button
                        onClick={() => toggleFlag(obj, "hidden")}
                        aria-label={obj.hidden ? "Show" : "Hide"}
                        aria-pressed={obj.hidden}
                        title={obj.hidden ? "Show" : "Hide"}
                      >
                        {obj.hidden ? (
                          <IconEyeOff size={13} />
                        ) : (
                          <IconEye size={13} />
                        )}
                      </button>
                      <button
                        onClick={() => toggleFlag(obj, "locked")}
                        aria-label={obj.locked ? "Unlock" : "Lock"}
                        aria-pressed={obj.locked}
                        title={obj.locked ? "Unlock" : "Lock"}
                      >
                        {obj.locked ? (
                          <IconLock size={13} />
                        ) : (
                          <IconUnlock size={13} />
                        )}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          {!readOnly && (
            <div className="layers-foot">
              <button
                className="btn"
                disabled={!canGroup}
                onClick={() => {
                  const id = groupObjects(
                    conn.doc,
                    conn.objects,
                    selection,
                    getUser()?.id ?? "",
                  );
                  if (id) setSelection([id]);
                }}
                title="Group selection (Ctrl+G)"
              >
                <IconGroup size={14} /> Group
              </button>
              <button
                className="btn"
                disabled={!canUngroup}
                onClick={() => {
                  const freed = ungroupObjects(conn.doc, conn.objects, [
                    ...selectedGroups,
                    ...groupsOfSelection,
                  ]);
                  setSelection(freed);
                }}
                title="Ungroup (Ctrl+Shift+G)"
              >
                Ungroup
              </button>
              <button
                className="btn icon-only danger"
                disabled={selection.length === 0}
                onClick={() => {
                  deleteObjects(
                    conn.doc,
                    conn.objects,
                    withGroupsResolved(conn.objects, selection),
                  );
                  setSelection([]);
                }}
                title="Delete selection"
                aria-label="Delete selection"
              >
                <IconTrash size={14} />
              </button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}
