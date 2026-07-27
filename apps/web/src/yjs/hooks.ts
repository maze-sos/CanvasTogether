import type { AwarenessState } from "@rcic/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import type { RoomConnection } from "./room";
import { readAll, type CanvasObj } from "./objects";

/** Objects map → plain array, re-read at most once per animation frame. */
export function useObjects(objects: Y.Map<Y.Map<unknown>> | null): CanvasObj[] {
  const [version, setVersion] = useState(0);
  const frame = useRef(0);

  useEffect(() => {
    if (!objects) return;
    const onChange = () => {
      if (frame.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        setVersion((v) => v + 1);
      });
    };
    objects.observeDeep(onChange);
    onChange();
    return () => {
      objects.unobserveDeep(onChange);
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [objects]);

  return useMemo(() => (objects ? readAll(objects) : []), [objects, version]);
}

export interface PeerState extends AwarenessState {
  clientId: number;
}

/** Other clients' awareness states (cursors, viewports, physics deltas). */
export function usePeers(conn: RoomConnection | null): PeerState[] {
  const [peers, setPeers] = useState<PeerState[]>([]);

  useEffect(() => {
    if (!conn) return;
    const awareness = conn.provider.awareness;
    if (!awareness) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const out: PeerState[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId === awareness.clientID) return;
        out.push({ clientId, ...(state as AwarenessState) });
      });
      setPeers(out);
    };
    const onChange = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    awareness.on("change", onChange);
    read();
    return () => {
      awareness.off("change", onChange);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [conn]);

  return peers;
}

/** Local client's awareness state. */
export function useLocalState(conn: RoomConnection | null): PeerState | null {
  const [local, setLocal] = useState<PeerState | null>(null);

  useEffect(() => {
    if (!conn) return;
    const awareness = conn.provider.awareness;
    if (!awareness) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const state = awareness.getLocalState();
      setLocal(
        state
          ? { clientId: awareness.clientID, ...(state as AwarenessState) }
          : null,
      );
    };
    const onChange = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    awareness.on("change", onChange);
    read();
    return () => {
      awareness.off("change", onChange);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [conn]);

  return local;
}

/** Throttled setter for one awareness field. */
export function useAwarenessField(
  conn: RoomConnection | null,
  field: string,
  hz = 30,
) {
  const last = useRef(0);
  const pending = useRef<unknown>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  return useMemo(() => {
    return (value: unknown) => {
      if (!conn) return;
      const now = performance.now();
      const interval = 1000 / hz;
      if (now - last.current >= interval) {
        last.current = now;
        conn.provider.setAwarenessField(field, value);
      } else {
        pending.current = value;
        if (!timer.current) {
          timer.current = setTimeout(
            () => {
              timer.current = null;
              last.current = performance.now();
              conn.provider.setAwarenessField(field, pending.current);
            },
            interval - (now - last.current),
          );
        }
      }
    };
  }, [conn, field, hz]);
}
