import { useEffect, useMemo, useRef, useState } from "react";
import { Layer, Rect, Stage } from "react-konva";
import * as Y from "yjs";
import { contentBounds, inflate } from "../canvas/geometry";
import { api } from "../lib/api";
import { useStore } from "../store";
import { readAll, type CanvasObj } from "../yjs/objects";
import { CanvasObject, type ObjectHandlers } from "../canvas/CanvasObject";
import {
  IconClock,
  IconClose,
  IconPause,
  IconPlay,
  IconReplayRestart,
} from "./icons";

interface Entry {
  update: Uint8Array;
  createdAt: string;
  actorName: string | null;
}

const noopHandlers: ObjectHandlers = {
  onSelect: () => undefined,
  onDragStart: () => undefined,
  onDragMove: () => undefined,
  onDragEnd: () => undefined,
  onDblClick: () => undefined,
  onPhysicsGrab: () => undefined,
  registerNode: () => undefined,
};

/**
 * Replays the room from its very first update by re-applying the append-only
 * UpdateLog to a fresh Y.Doc at the slider position.
 */
export function TimeTravel({ slug }: { slug: string }) {
  const { setReplayOpen } = useStore();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [objs, setObjs] = useState<CanvasObj[]>([]);
  const docRef = useRef<{ doc: Y.Doc; applied: number } | null>(null);

  // Load full history (paged).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all: Entry[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 40; page++) {
          const res = await api.history(slug, cursor);
          for (const e of res.entries) {
            all.push({
              update: Uint8Array.from(atob(e.update), (c) => c.charCodeAt(0)),
              createdAt: e.createdAt,
              actorName: e.actorName,
            });
          }
          if (!res.nextCursor) break;
          cursor = res.nextCursor;
        }
        if (!cancelled) {
          setEntries(all);
          setPos(all.length);
        }
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Rebuild/extend the replay doc at slider position.
  useEffect(() => {
    if (!entries) return;
    let ref = docRef.current;
    if (!ref || ref.applied > pos) {
      ref?.doc.destroy();
      ref = { doc: new Y.Doc(), applied: 0 };
      docRef.current = ref;
    }
    for (let i = ref.applied; i < pos; i++)
      Y.applyUpdate(ref.doc, entries[i].update);
    ref.applied = pos;
    setObjs(readAll(ref.doc.getMap<Y.Map<unknown>>("objects")));
  }, [entries, pos]);

  useEffect(() => () => docRef.current?.doc.destroy(), []);

  // Autoplay.
  useEffect(() => {
    if (!playing || !entries) return;
    if (pos >= entries.length) {
      setPlaying(false);
      return;
    }
    const step = Math.max(1, Math.round(entries.length / 400));
    const t = setTimeout(
      () => setPos((p) => Math.min(entries.length, p + step)),
      50,
    );
    return () => clearTimeout(t);
  }, [playing, pos, entries]);

  const view = useMemo(() => {
    const vw = Math.min(window.innerWidth * 0.86, 1100);
    const vh = Math.min(window.innerHeight * 0.6, 640);
    const b = contentBounds(objs);
    if (!b) return { vw, vh, scale: 1, x: 0, y: 0 };
    const ib = inflate(b, 60);
    const scale = Math.min(vw / ib.w, vh / ib.h, 1.5);
    return {
      vw,
      vh,
      scale,
      x: (vw - ib.w * scale) / 2 - ib.x * scale,
      y: (vh - ib.h * scale) / 2 - ib.y * scale,
    };
  }, [objs]);

  const current =
    entries && pos > 0 ? entries[Math.min(pos, entries.length) - 1] : null;

  return (
    <div className="modal-backdrop" onClick={() => setReplayOpen(false)}>
      <div className="modal replay" onClick={(e) => e.stopPropagation()}>
        <div className="replay-head">
          <h2>
            <IconClock size={20} /> Session replay
          </h2>
          <button
            className="btn icon-only"
            onClick={() => setReplayOpen(false)}
            aria-label="Close replay"
          >
            <IconClose size={16} />
          </button>
        </div>
        {error && <p className="error">History unavailable: {error}</p>}
        {!entries && !error && <p className="muted">Loading history…</p>}
        {entries && (
          <>
            <div className="replay-stage">
              <Stage
                width={view.vw}
                height={view.vh}
                x={view.x}
                y={view.y}
                scaleX={view.scale}
                scaleY={view.scale}
                listening={false}
              >
                <Layer>
                  <Rect
                    x={-1e6}
                    y={-1e6}
                    width={2e6}
                    height={2e6}
                    fill="#0f1117"
                  />
                  {objs.map((o) => (
                    <CanvasObject
                      key={o.id}
                      obj={o}
                      draggable={false}
                      physicsTool={false}
                      editing={false}
                      handlers={noopHandlers}
                    />
                  ))}
                </Layer>
              </Stage>
            </div>
            <div className="replay-controls">
              <button
                className="btn icon-only"
                onClick={() => {
                  if (!playing && pos >= entries.length) setPos(0);
                  setPlaying((p) => !p);
                }}
                aria-label={playing ? "Pause" : "Play"}
              >
                {playing ? (
                  <IconPause size={16} />
                ) : pos >= entries.length ? (
                  <IconReplayRestart size={16} />
                ) : (
                  <IconPlay size={16} />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={entries.length}
                value={pos}
                onChange={(e) => {
                  setPlaying(false);
                  setPos(Number(e.target.value));
                }}
              />
              <span className="replay-meta">
                {pos}/{entries.length}
                {current && (
                  <>
                    {" · "}
                    {new Date(current.createdAt).toLocaleTimeString()}
                    {current.actorName ? ` · ${current.actorName}` : ""}
                  </>
                )}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
