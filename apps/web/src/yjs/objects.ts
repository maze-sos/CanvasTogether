import {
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

/** Read one object's Y.Map into a plain renderable object. */
export function readObject(id: string, m: Y.Map<unknown>): CanvasObj {
  const text = m.get("text");
  return {
    ...(OBJECT_DEFAULTS as Omit<BaseObject, "id" | "type" | "createdBy">),
    id,
    type: (m.get("type") as ObjectType) ?? "shape",
    x: (m.get("x") as number) ?? 0,
    y: (m.get("y") as number) ?? 0,
    w: (m.get("w") as number) ?? 160,
    h: (m.get("h") as number) ?? 100,
    rotation: (m.get("rotation") as number) ?? 0,
    z: (m.get("z") as number) ?? 0,
    fill: (m.get("fill") as string) ?? OBJECT_DEFAULTS.fill,
    stroke: (m.get("stroke") as string) ?? OBJECT_DEFAULTS.stroke,
    fontSize: (m.get("fontSize") as number) ?? OBJECT_DEFAULTS.fontSize,
    shape: (m.get("shape") as BaseObject["shape"]) ?? "rect",
    url: (m.get("url") as string) ?? "",
    physics: (m.get("physics") as boolean) ?? false,
    createdBy: (m.get("createdBy") as string) ?? "",
    text: text instanceof Y.Text ? text.toString() : "",
  };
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
        } else {
          copy.set(k, v);
        }
      });
      const nid = newId();
      objects.set(nid, copy);
      newIds.push(nid);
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
