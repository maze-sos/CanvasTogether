import { Group, Layer, Rect, Text } from "react-konva";
import { useMemo } from "react";
import type { PeerState } from "../yjs/hooks";
import type { CanvasObj } from "../yjs/objects";
import { contentBounds } from "./geometry";

interface Props {
  peers: PeerState[];
  objects: CanvasObj[];
  scale: number;
}

interface SingleMark {
  key: string;
  kind: "single";
  obj: CanvasObj;
  color: string;
  name: string;
  first: boolean;
}

interface GroupMark {
  key: string;
  kind: "group";
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  color: string;
  name: string;
  first: boolean;
}

type Mark = SingleMark | GroupMark;

/**
 * Outlines what other people currently have selected, in their own colour.
 *
 * Without it, the only sign that someone else is about to change something is
 * their cursor hovering nearby — you find out what they were doing after they
 * have done it. Awareness-only: no document writes, nothing persisted.
 */
export function PeerSelectionsLayer({ peers, objects, scale }: Props) {
  const byId = useMemo(() => {
    const map = new Map<string, CanvasObj>();
    for (const o of objects) map.set(o.id, o);
    return map;
  }, [objects]);

  const membersOf = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const o of objects) {
      if (!o.groupId) continue;
      map.set(o.groupId, [...(map.get(o.groupId) ?? []), o.id]);
    }
    return map;
  }, [objects]);

  const marks = useMemo(() => {
    const out: Mark[] = [];
    for (const peer of peers) {
      if (!peer.user || !peer.selection?.length) continue;
      const color = peer.user.color;
      const name = peer.user.name;
      const selSet = new Set(peer.selection);
      const consumed = new Set<string>();
      let first = true;

      // A peer's selection is always a flat list of object ids — grouping a
      // selection replaces it with the new group's own id, but every other
      // path (clicking a member, dragging, multi-select) expands straight to
      // member ids instead. So "this whole group is selected" isn't a literal
      // id in the list; it's every one of a group's members being present.
      // Boxing each member separately then reads as a peer having selected a
      // scatter of unrelated objects, not one group — draw a single outline
      // around the group's full bounds instead, exactly like selecting a
      // group locally shows one Transformer box around all of it.
      const candidateGroups = new Set<string>();
      for (const id of peer.selection) {
        const gid = byId.get(id)?.groupId;
        if (gid) candidateGroups.add(gid);
      }
      for (const gid of candidateGroups) {
        const members = membersOf.get(gid) ?? [];
        if (members.length === 0 || !members.every((m) => selSet.has(m)))
          continue;
        const liveMembers = members
          .map((m) => {
            const obj = byId.get(m);
            if (!obj || obj.hidden) return null;
            const live = peer.xf?.[m];
            return live
              ? { ...obj, x: live.x, y: live.y, w: live.w, h: live.h }
              : obj;
          })
          .filter((o): o is CanvasObj => o !== null);
        const bounds = contentBounds(liveMembers);
        if (!bounds) continue;
        const groupObj = byId.get(gid);
        out.push({
          key: `${peer.clientId}-g-${gid}`,
          kind: "group",
          ...bounds,
          label: groupObj?.name || "Group",
          color,
          name,
          first,
        });
        first = false;
        for (const m of members) consumed.add(m);
      }

      peer.selection.forEach((id) => {
        if (consumed.has(id)) return;
        const obj = byId.get(id);
        if (!obj || obj.hidden || obj.type === "group") return;
        // While that peer is mid-drag/resize/rotate, their broadcast in-flight
        // geometry is the freshest truth — the document only catches up on
        // release. Without this the outline sits frozen at the pre-gesture
        // box while the shape itself (driven by the same xf) moves freely.
        const live = peer.xf?.[id];
        out.push({
          key: `${peer.clientId}-${id}`,
          kind: "single",
          obj: live
            ? {
                ...obj,
                x: live.x,
                y: live.y,
                w: live.w,
                h: live.h,
                rotation: live.r,
              }
            : obj,
          color,
          name,
          first,
        });
        first = false;
      });
    }
    return out;
  }, [peers, byId, membersOf]);

  if (marks.length === 0) return null;

  const px = 1 / scale; // keep strokes and labels screen-constant

  return (
    <Layer listening={false}>
      {marks.map((m) => {
        const label = m.kind === "group" ? `${m.name} · ${m.label}` : m.name;
        const x = m.kind === "group" ? m.x : m.obj.x;
        const y = m.kind === "group" ? m.y : m.obj.y;
        const w = m.kind === "group" ? m.w : m.obj.w;
        const h = m.kind === "group" ? m.h : m.obj.h;
        const rotation = m.kind === "group" ? 0 : m.obj.rotation;
        return (
          <Group key={m.key} x={x} y={y} rotation={rotation}>
            <Rect
              width={w}
              height={h}
              stroke={m.color}
              strokeWidth={(m.kind === "group" ? 2 : 1.5) * px}
              dash={[6 * px, 4 * px]}
              cornerRadius={3 * px}
            />
            {m.first && (
              <>
                <Rect
                  x={-1 * px}
                  y={-16 * px}
                  width={(label.length * 6 + 12) * px}
                  height={14 * px}
                  fill={m.color}
                  cornerRadius={3 * px}
                />
                <Text
                  x={5 * px}
                  y={-13 * px}
                  text={label}
                  fontSize={9 * px}
                  fontStyle="bold"
                  fill="#fff"
                />
              </>
            )}
          </Group>
        );
      })}
    </Layer>
  );
}
