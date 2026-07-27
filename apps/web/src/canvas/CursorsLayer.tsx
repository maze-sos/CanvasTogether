import { useEffect, useRef, useState } from "react";
import { Circle, Group, Layer, Path, Rect, Text } from "react-konva";
import type { PeerState } from "../yjs/hooks";

interface Props {
  peers: PeerState[];
  scale: number;
  localClientId?: number;
}

interface Pos {
  x: number;
  y: number;
}

interface TrailPoint {
  x: number;
  y: number;
  time: number;
}

interface PeerCursorState {
  current: Pos;
  target: Pos;
  trail: TrailPoint[];
}

export function CursorsLayer({ peers, scale, localClientId }: Props) {
  const inv = 1 / scale;
  const cursorsRef = useRef<Map<number, PeerCursorState>>(new Map());
  const [, setTick] = useState(0);
  // The animate loop below is a persistent rAF effect (empty deps, started
  // once), so it can't close over `peers` directly — it would only ever see
  // the value from first mount. Read the current value through a ref instead.
  const peersRef = useRef(peers);
  peersRef.current = peers;

  // Sync targets & trails when peers change
  useEffect(() => {
    const activeIds = new Set(peers.map((p) => p.clientId));
    const now = Date.now();

    // Remove disconnections
    for (const id of cursorsRef.current.keys()) {
      if (!activeIds.has(id)) cursorsRef.current.delete(id);
    }

    peers.forEach((p) => {
      if (!p.cursor || !p.user) return;
      const target = p.cursor;
      let state = cursorsRef.current.get(p.clientId);

      if (!state) {
        state = {
          current: { ...target },
          target: { ...target },
          trail: [],
        };
        cursorsRef.current.set(p.clientId, state);
      } else {
        const dx = Math.abs(state.target.x - target.x);
        const dy = Math.abs(state.target.y - target.y);

        if (dx > 0.5 || dy > 0.5) {
          state.target = { ...target };
          state.trail.push({
            x: state.current.x,
            y: state.current.y,
            time: now,
          });
          if (state.trail.length > 8) state.trail.shift();
        }
      }
    });
  }, [peers]);

  // Smooth 60fps LERP loop
  useEffect(() => {
    let frameId: number;

    const animate = () => {
      const now = Date.now();
      let needsRedraw = false;

      cursorsRef.current.forEach((state) => {
        // Prune old trail points (older than 400ms)
        state.trail = state.trail.filter((pt) => now - pt.time < 400);

        // LERP towards target position
        const dx = state.target.x - state.current.x;
        const dy = state.target.y - state.current.y;

        if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
          state.current.x += dx * 0.25;
          state.current.y += dy * 0.25;
          needsRedraw = true;
        } else {
          state.current.x = state.target.x;
          state.current.y = state.target.y;
        }

        if (state.trail.length > 0) needsRedraw = true;
      });

      // Thoughts fade over their last 10s and vanish at 60s — keep the loop
      // hot while any are still live so that happens on time, not just on
      // the next unrelated cursor move.
      if (
        peersRef.current.some(
          (p) => p.thought && now - p.thought.postedAt < 60_000,
        )
      ) {
        needsRedraw = true;
      }

      if (needsRedraw) {
        setTick((t) => (t + 1) % 1000000);
      }

      frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frameId);
  }, []);

  return (
    <Layer listening={false}>
      {/* Fading Trails */}
      {peers.map((p) => {
        if (p.clientId === localClientId) return null; // No trail for local
        const user = p.user;
        if (!user) return null;
        const state = cursorsRef.current.get(p.clientId);
        if (!state || state.trail.length === 0) return null;

        const now = Date.now();
        return state.trail.map((pt, idx) => {
          const age = now - pt.time;
          const alpha = Math.max(0, (1 - age / 400) * 0.45);
          const r = (3 + idx * 0.6) * inv;
          return (
            <Circle
              key={`trail-${p.clientId}-${idx}-${pt.time}`}
              x={pt.x}
              y={pt.y}
              radius={r}
              fill={user.color}
              opacity={alpha}
            />
          );
        });
      })}

      {/* Peer Cursors */}
      {peers.map((p) => {
        if (!p.cursor || !p.user) return null;
        const state = cursorsRef.current.get(p.clientId);
        const pos = state ? state.current : p.cursor;
        const label = p.user.name;
        const w = label.length * 7.5 + 14;

        const isLocal = p.clientId === localClientId;

        return (
          <Group key={p.clientId} x={pos.x} y={pos.y} scaleX={inv} scaleY={inv}>
            {!isLocal && (
              <>
                <Path
                  data="M0 0 L14 10 L8 11 L11 18 L8.5 19 L5.5 12 L1 16 Z"
                  fill={p.user.color}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <Rect
                  x={14}
                  y={16}
                  width={w}
                  height={22}
                  fill={p.user.color}
                  cornerRadius={11}
                  shadowColor="rgba(0,0,0,0.35)"
                  shadowBlur={6}
                  shadowOffset={{ x: 0, y: 2 }}
                />
                <Text
                  x={21}
                  y={21}
                  text={label}
                  fontSize={12}
                  fill="#ffffff"
                  fontStyle="bold"
                />
              </>
            )}
            {p.thought &&
              (() => {
                const age = Date.now() - p.thought.postedAt;
                if (age >= 60_000) return null;
                // Full opacity until the last 10s, then fade out.
                const opacity = age > 50_000 ? (60_000 - age) / 10_000 : 1;
                const maxW = 220;
                const padX = 10;
                const padY = 8;
                const fontSize = 12.5;
                const innerW = maxW - padX * 2;
                const charsPerLine = Math.max(1, Math.floor(innerW / 7));
                const lines = Math.max(
                  1,
                  Math.ceil(p.thought.text.length / charsPerLine),
                );
                const boxH = padY * 2 + lines * (fontSize + 4);
                return (
                  <Group x={0} y={-boxH - 14} opacity={opacity}>
                    <Rect
                      x={-maxW / 2}
                      y={0}
                      width={maxW}
                      height={boxH}
                      fill="rgba(15,17,23,0.94)"
                      stroke={p.user!.color}
                      strokeWidth={1.5}
                      cornerRadius={10}
                      shadowColor="rgba(0,0,0,0.4)"
                      shadowBlur={8}
                    />
                    <Text
                      x={-maxW / 2 + padX}
                      y={padY}
                      width={innerW}
                      text={p.thought.text}
                      fontSize={fontSize}
                      fill="#f1f5f9"
                      align="center"
                      wrap="word"
                    />
                  </Group>
                );
              })()}
          </Group>
        );
      })}
    </Layer>
  );
}
