import {
  defaultObjectName,
  LIMITS,
  OBJECT_DEFAULTS,
  type BaseObject,
  type ObjectType,
} from "@rcic/shared";
import * as Y from "yjs";
import { localOrigin } from "./room";

export type CanvasObj = BaseObject & { text: string };

let counter = 0;
export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${counter++}`;
}

export function tx(doc: Y.Doc, fn: () => void) {
  doc.transact(fn, localOrigin);
}

/**
 * Read one object's Y.Map into a plain renderable object.
 *
 * Every field falls back to its default, so documents written before a field
 * existed keep loading — the room from last week has no `locked` key and must
 * not come back as `undefined`.
 */
export function readObject(id: string, m: Y.Map<unknown>): CanvasObj {
  const text = m.get("text");
  const num = (k: string, fallback: number) =>
    typeof m.get(k) === "number" ? (m.get(k) as number) : fallback;
  const bool = (k: string, fallback: boolean) =>
    typeof m.get(k) === "boolean" ? (m.get(k) as boolean) : fallback;

  return {
    ...(OBJECT_DEFAULTS as Omit<BaseObject, "id" | "type" | "createdBy">),
    id,
    type: (m.get("type") as ObjectType) ?? "shape",
    x: num("x", 0),
    y: num("y", 0),
    w: num("w", 160),
    h: num("h", 100),
    rotation: num("rotation", 0),
    z: num("z", 0),
    fill: (m.get("fill") as string) ?? OBJECT_DEFAULTS.fill,
    stroke: (m.get("stroke") as string) ?? OBJECT_DEFAULTS.stroke,
    fontSize: num("fontSize", OBJECT_DEFAULTS.fontSize),
    shape: (m.get("shape") as BaseObject["shape"]) ?? "rect",
    url: (m.get("url") as string) ?? "",
    physics: bool("physics", false),
    createdBy: (m.get("createdBy") as string) ?? "",
    name: (m.get("name") as string) ?? "",
    hidden: bool("hidden", false),
    locked: bool("locked", false),
    groupId: (m.get("groupId") as string) ?? "",
    sectionId: (m.get("sectionId") as string) ?? "",
    opacity: num("opacity", 1),
    brightness: num("brightness", 0),
    contrast: num("contrast", 0),
    grayscale: num("grayscale", 0),
    cropX: num("cropX", 0),
    cropY: num("cropY", 0),
    cropW: num("cropW", 0),
    cropH: num("cropH", 0),
    keepRatio: bool("keepRatio", false),
    dash: (m.get("dash") as BaseObject["dash"]) ?? OBJECT_DEFAULTS.dash,
    sides: num("sides", OBJECT_DEFAULTS.sides),
    starPoints: num("starPoints", OBJECT_DEFAULTS.starPoints),
    innerRadius: num("innerRadius", OBJECT_DEFAULTS.innerRadius),
    connectFrom: (m.get("connectFrom") as string) ?? "",
    connectTo: (m.get("connectTo") as string) ?? "",
    flip: bool("flip", false),
    cornerRadius: num("cornerRadius", OBJECT_DEFAULTS.cornerRadius),
    strokeWidth: num("strokeWidth", OBJECT_DEFAULTS.strokeWidth),
    shadow: bool("shadow", false),
    shadowBlur: num("shadowBlur", OBJECT_DEFAULTS.shadowBlur),
    shadowColor:
      (m.get("shadowColor") as string) ?? OBJECT_DEFAULTS.shadowColor,
    bold: bool("bold", false),
    italic: bool("italic", false),
    underline: bool("underline", false),
    fontFamily: (m.get("fontFamily") as string) ?? OBJECT_DEFAULTS.fontFamily,
    textAlign:
      (m.get("textAlign") as BaseObject["textAlign"]) ??
      OBJECT_DEFAULTS.textAlign,
    text: text instanceof Y.Text ? text.toString() : "",
  };
}

/** Display label: the author's name if set, else a type-based default. */
export function objectLabel(obj: CanvasObj): string {
  if (obj.name.trim()) return obj.name;
  if (obj.type === "text" || obj.type === "sticky") {
    const firstLine = obj.text.trim().split("\n")[0];
    if (firstLine) {
      return firstLine.length > 28 ? `${firstLine.slice(0, 28)}…` : firstLine;
    }
  }
  return defaultObjectName(obj.type, obj.shape);
}

export function readAll(objects: Y.Map<Y.Map<unknown>>): CanvasObj[] {
  const out: CanvasObj[] = [];
  objects.forEach((m, id) => out.push(readObject(id, m)));
  out.sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  return out;
}

export function maxZ(objects: Y.Map<Y.Map<unknown>>): number {
  let z = 0;
  objects.forEach((m) => {
    z = Math.max(z, (m.get("z") as number) ?? 0);
  });
  return z;
}

export function createObject(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  init: Partial<CanvasObj> & { type: ObjectType; createdBy: string },
): string | null {
  if (objects.size >= LIMITS.MAX_OBJECTS_PER_ROOM) return null;
  const id = newId();
  tx(doc, () => {
    const m = new Y.Map<unknown>();
    const { text, ...rest } = {
      ...OBJECT_DEFAULTS,
      z: maxZ(objects) + 1,
      ...init,
    };
    for (const [k, v] of Object.entries(rest)) m.set(k, v);
    if (init.type === "text" || init.type === "sticky") {
      const t = new Y.Text();
      if (text) t.insert(0, text);
      m.set("text", t);
    }
    objects.set(id, m);
  });
  return id;
}

export function updateObject(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  id: string,
  patch: Partial<Omit<CanvasObj, "id" | "text">>,
) {
  const m = objects.get(id);
  if (!m) return;
  tx(doc, () => {
    for (const [k, v] of Object.entries(patch)) {
      if (m.get(k) !== v) m.set(k, v);
    }
  });
}

export function updateMany(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  patches: Record<string, Partial<Omit<CanvasObj, "id" | "text">>>,
) {
  tx(doc, () => {
    for (const [id, patch] of Object.entries(patches)) {
      const m = objects.get(id);
      if (!m) continue;
      for (const [k, v] of Object.entries(patch)) {
        if (m.get(k) !== v) m.set(k, v);
      }
    }
  });
}

export function deleteObjects(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
) {
  tx(doc, () => {
    for (const id of ids) objects.delete(id);
  });
}

export function duplicateObjects(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
): string[] {
  // Respect the room cap: a large multi-select duplicate must not blow past
  // MAX_OBJECTS_PER_ROOM the way single creates can't.
  const room = LIMITS.MAX_OBJECTS_PER_ROOM - objects.size;
  if (room <= 0) return [];
  const toCopy = ids.slice(0, room);
  const newIds: string[] = [];
  // Copying a grouped object must not silently add it to the original group —
  // each duplicated group becomes its own group.
  const remappedGroups = new Map<string, string>();

  tx(doc, () => {
    let z = maxZ(objects);
    for (const id of toCopy) {
      const src = objects.get(id);
      if (!src) continue;
      const copy = new Y.Map<unknown>();
      src.forEach((v, k) => {
        if (v instanceof Y.Text) {
          const t = new Y.Text();
          t.insert(0, v.toString());
          copy.set(k, t);
        } else if (k === "x" || k === "y") {
          copy.set(k, (v as number) + 24);
        } else if (k === "z") {
          copy.set(k, ++z);
        } else if (k === "groupId" && typeof v === "string" && v) {
          let mapped = remappedGroups.get(v);
          if (!mapped) {
            mapped = newId();
            remappedGroups.set(v, mapped);
          }
          copy.set(k, mapped);
        } else {
          copy.set(k, v);
        }
      });
      const nid = newId();
      objects.set(nid, copy);
      newIds.push(nid);
    }

    // Mint the group entries the copies now point at.
    for (const [srcGroupId, newGroupId] of remappedGroups) {
      const srcGroup = objects.get(srcGroupId);
      const g = new Y.Map<unknown>();
      for (const [k, v] of Object.entries({
        ...OBJECT_DEFAULTS,
        type: "group",
        createdBy: (srcGroup?.get("createdBy") as string) ?? "",
        name: (srcGroup?.get("name") as string) ?? "",
        z: ++z,
      })) {
        g.set(k, v);
      }
      objects.set(newGroupId, g);
    }
  });
  return newIds;
}

export function getYText(
  objects: Y.Map<Y.Map<unknown>>,
  id: string,
): Y.Text | null {
  const m = objects.get(id);
  const t = m?.get("text");
  return t instanceof Y.Text ? t : null;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

/**
 * Wrap the given objects in a new `group` entry.
 *
 * The group is a sibling in the same flat map, and membership is a `groupId`
 * scalar on each member. Two people grouping overlapping selections therefore
 * only ever race on a per-member last-write-wins field, instead of fighting
 * over a shared children array.
 *
 * Objects already in a group are re-parented; nesting is not supported.
 */
export function groupObjects(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
  createdBy: string,
): string | null {
  const members = ids.filter((id) => {
    const m = objects.get(id);
    return m && m.get("type") !== "group";
  });
  if (members.length < 2) return null;
  if (objects.size >= LIMITS.MAX_OBJECTS_PER_ROOM) return null;

  const groupId = newId();
  tx(doc, () => {
    const g = new Y.Map<unknown>();
    for (const [k, v] of Object.entries({
      ...OBJECT_DEFAULTS,
      type: "group",
      createdBy,
      // Sits just under its topmost member so the tray order reads correctly.
      z: Math.max(
        ...members.map((id) => (objects.get(id)?.get("z") as number) ?? 0),
      ),
    })) {
      g.set(k, v);
    }
    objects.set(groupId, g);
    for (const id of members) objects.get(id)?.set("groupId", groupId);
  });
  return groupId;
}

/** Dissolve groups, leaving their members in place. @returns freed member ids. */
export function ungroupObjects(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  groupIds: string[],
): string[] {
  const freed: string[] = [];
  tx(doc, () => {
    for (const gid of groupIds) {
      objects.forEach((m, id) => {
        if (m.get("groupId") === gid) {
          m.set("groupId", "");
          freed.push(id);
        }
      });
      if (objects.get(gid)?.get("type") === "group") objects.delete(gid);
    }
  });
  return freed;
}

/** Member ids of a group, in render order. */
export function groupMembers(
  objects: Y.Map<Y.Map<unknown>>,
  groupId: string,
): string[] {
  const out: string[] = [];
  objects.forEach((m, id) => {
    if (m.get("groupId") === groupId) out.push(id);
  });
  return out;
}

/**
 * Expand a selection so that picking any member picks its whole group, and
 * picking a group picks its members. Groups have no geometry of their own, so
 * what the transformer actually manipulates is always the members.
 */
export function expandSelection(
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
): string[] {
  const out = new Set<string>();
  const groups = new Set<string>();

  for (const id of ids) {
    const m = objects.get(id);
    if (!m) continue;
    if (m.get("type") === "group") groups.add(id);
    else {
      const gid = m.get("groupId") as string | undefined;
      if (gid) groups.add(gid);
      else out.add(id);
    }
  }
  for (const gid of groups) {
    for (const memberId of groupMembers(objects, gid)) out.add(memberId);
  }
  return [...out];
}

/** Deleting a group deletes its members; deleting members prunes empty groups. */
export function withGroupsResolved(
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
): string[] {
  const out = new Set(ids);
  for (const id of ids) {
    if (objects.get(id)?.get("type") === "group") {
      for (const memberId of groupMembers(objects, id)) out.add(memberId);
    }
  }
  // Any group left without members is dead weight.
  objects.forEach((m, gid) => {
    if (m.get("type") !== "group" || out.has(gid)) return;
    const members = groupMembers(objects, gid);
    if (members.length > 0 && members.every((mid) => out.has(mid))) {
      out.add(gid);
    }
  });
  return [...out];
}

// ---------------------------------------------------------------------------
// Z-order
// ---------------------------------------------------------------------------

/**
 * Rewrite z so `ids` sit immediately above `afterId` (or at the bottom when
 * null), preserving the order within `ids`.
 *
 * Reassigns every object a dense integer rather than nudging one value, because
 * repeated relative moves otherwise drift into fractional or negative z and the
 * ordering becomes hard to reason about.
 */
export function reorderObjects(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
  afterId: string | null,
) {
  const ordered = readAll(objects).map((o) => o.id);
  const moving = new Set(ids);
  const rest = ordered.filter((id) => !moving.has(id));
  const block = ordered.filter((id) => moving.has(id));

  const at = afterId === null ? 0 : rest.indexOf(afterId) + 1;
  const next = [...rest.slice(0, at), ...block, ...rest.slice(at)];

  tx(doc, () => {
    next.forEach((id, index) => {
      const m = objects.get(id);
      if (m && m.get("z") !== index) m.set("z", index);
    });
  });
}

export function bringToFront(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
) {
  const ordered = readAll(objects).map((o) => o.id);
  const last = [...ordered].reverse().find((id) => !ids.includes(id)) ?? null;
  reorderObjects(doc, objects, ids, last);
}

export function sendToBack(
  doc: Y.Doc,
  objects: Y.Map<Y.Map<unknown>>,
  ids: string[],
) {
  reorderObjects(doc, objects, ids, null);
}
