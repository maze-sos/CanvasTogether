import { Group, Layer, Path, Rect, Text } from "react-konva";
import type { PeerState } from "../yjs/hooks";

interface Props {
  peers: PeerState[];
  scale: number;
}

export function CursorsLayer({ peers, scale }: Props) {
  const inv = 1 / scale;
  return (
    <Layer listening={false}>
      {peers.map((p) => {
        if (!p.cursor || !p.user) return null;
        const label = p.user.name;
        const w = label.length * 7.5 + 14;
        return (
          <Group
            key={p.clientId}
            x={p.cursor.x}
            y={p.cursor.y}
            scaleX={inv}
            scaleY={inv}
          >
            <Path
              data="M0 0 L14 10 L8 11 L11 18 L8.5 19 L5.5 12 L1 16 Z"
              fill={p.user.color}
              stroke="#fff"
              strokeWidth={1}
            />
            <Rect
              x={14}
              y={16}
              width={w}
              height={22}
              fill={p.user.color}
              cornerRadius={11}
            />
            <Text
              x={21}
              y={21}
              text={label}
              fontSize={12}
              fill="#fff"
              fontStyle="bold"
            />
          </Group>
        );
      })}
    </Layer>
  );
}
