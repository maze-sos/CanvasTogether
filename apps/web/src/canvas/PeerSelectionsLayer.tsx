import { Group, Layer, Rect, Text } from "react-konva";
import { useMemo } from "react";
import type { PeerState } from "../yjs/hooks";
import type { CanvasObj } from "../yjs/objects";

interface Props {
  peers: PeerState[];
  objects: CanvasObj[];
  scale: number;
}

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
    const out: {
      key: string;
      obj: CanvasObj;
      color: string;
      name: string;
      first: boolean;
    }[] = [];
    for (const peer of peers) {
      if (!peer.user || !peer.selection?.length) continue;
      // A group has no geometry, so outline what it contains — otherwise a
      // peer who has grouped their selection appears to have selected nothing.
      const ids = peer.selection.flatMap((id) =>
        byId.get(id)?.type === "group" ? (membersOf.get(id) ?? []) : [id],
      );
      ids.forEach((id, index) => {
        const obj = byId.get(id);
        if (!obj || obj.hidden || obj.type === "group") return;
        out.push({
          key: `${peer.clientId}-${id}`,
          obj,
          color: peer.user!.color,
          name: peer.user!.name,
          first: index === 0,
        });
      });
    }
    return out;
  }, [peers, byId, membersOf]);

  if (marks.length === 0) return null;

  const px = 1 / scale; // keep strokes and labels screen-constant

  return (
    <Layer listening={false}>
      {marks.map(({ key, obj, color, name, first }) => (
        <Group key={key} x={obj.x} y={obj.y} rotation={obj.rotation}>
          <Rect
            width={obj.w}
            height={obj.h}
            stroke={color}
            strokeWidth={1.5 * px}
            dash={[6 * px, 4 * px]}
            cornerRadius={3 * px}
          />
          {first && (
            <>
              <Rect
                x={-1 * px}
                y={-16 * px}
                width={(name.length * 6 + 12) * px}
                height={14 * px}
                fill={color}
                cornerRadius={3 * px}
              />
              <Text
                x={5 * px}
                y={-13 * px}
                text={name}
                fontSize={9 * px}
                fontStyle="bold"
                fill="#fff"
              />
            </>
          )}
        </Group>
      ))}
    </Layer>
  );
}
