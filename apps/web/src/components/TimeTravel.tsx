import type Konva from "konva";
import { useEffect, useMemo, useRef, useState } from "react";
import { Layer, Rect, Stage } from "react-konva";
import * as Y from "yjs";
import { contentBounds, inflate } from "../canvas/geometry";
import {
  canRecordReplay,
  downloadBlob,
  ReplayRecorder,
} from "../export/replayRecorder";
import { api } from "../lib/api";
import { useStore } from "../store";
import { readAll, type CanvasObj } from "../yjs/objects";
import { CanvasObject, type ObjectHandlers } from "../canvas/CanvasObject";
import {
  IconClock,
  IconClose,
  IconDownload,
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
  onConnectorStart: () => undefined,
  registerNode: () => undefined,
};

/**
 * Replays the room from its very first update by re-applying the append-only
 * UpdateLog to a fresh Y.Doc at the slider position.
 */
export function TimeTravel({ slug }: { slug: string }) {
  const setReplayOpen = useStore((s) => s.setReplayOpen);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [objs, setObjs] = useState<CanvasObj[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordProgress, setRecordProgress] = useState(0);
  const docRef = useRef<{ doc: Y.Doc; applied: number } | null>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const recorderRef = useRef<ReplayRecorder | null>(null);
  const cancelRef = useRef(false);
  const showToast = useStore((s) => s.showToast);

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

  /**
   * Play the whole session through, compositing a frame per step, and save the
   * result as WebM.
   *
   * The tick is driven here rather than reusing autoplay because a recording
   * has to advance only once the previous frame is actually on the canvas —
   * otherwise the video drops frames that the on-screen playback showed fine.
   */
  const record = async () => {
    const stage = stageRef.current;
    if (!stage || !entries || entries.length === 0 || recording) return;

    setPlaying(false);
    setRecording(true);
    setRecordProgress(0);
    setPos(0);

    const FRAMES = 240; // ~8s at 30fps regardless of how long the session was
    const step = Math.max(1, Math.ceil(entries.length / FRAMES));
    let recorder: ReplayRecorder | null = null;

    try {
      recorder = new ReplayRecorder({
        stage,
        background: "#0f1117",
        fps: 30,
      });
      recorderRef.current = recorder;

      for (let at = 0; at <= entries.length; at += step) {
        if (cancelRef.current) break;
        setPos(Math.min(at, entries.length));
        // Wait for React to render this position and Konva to draw it.
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        recorder.captureFrame();
        setRecordProgress(Math.min(1, at / entries.length));
      }

      // Hold on the finished board so the video doesn't end mid-thought.
      if (!cancelRef.current) {
        setPos(entries.length);
        await new Promise((r) => setTimeout(r, 120));
        for (let i = 0; i < 20; i++) recorder.captureFrame();
      }

      const blob = await recorder.finish();
      if (!cancelRef.current) {
        downloadBlob(blob, `${slug}-replay.webm`);
        showToast("Replay saved as a video", "success");
      }
    } catch (err) {
      recorder?.cancel();
      showToast(`Recording failed — ${(err as Error).message}`, "error");
    } finally {
      recorderRef.current = null;
      cancelRef.current = false;
      setRecording(false);
      setRecordProgress(0);
    }
  };

  const cancelRecording = () => {
    cancelRef.current = true;
    recorderRef.current?.cancel();
  };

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
                ref={stageRef}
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
                      connectorTool={false}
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
                disabled={recording}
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
                disabled={recording}
                aria-label="Replay position"
                onChange={(e) => {
                  setPlaying(false);
                  setPos(Number(e.target.value));
                }}
              />
              <span className="replay-meta">
                {recording
                  ? `Recording… ${Math.round(recordProgress * 100)}%`
                  : `${pos}/${entries.length}`}
                {!recording && current && (
                  <>
                    {" · "}
                    {new Date(current.createdAt).toLocaleTimeString()}
                    {current.actorName ? ` · ${current.actorName}` : ""}
                  </>
                )}
              </span>
              {canRecordReplay() && (
                <button
                  className={`btn ${recording ? "danger" : ""}`}
                  onClick={() =>
                    recording ? cancelRecording() : void record()
                  }
                  title={
                    recording
                      ? "Stop recording"
                      : "Play the session through and save it as a video"
                  }
                >
                  {recording ? (
                    <>
                      <IconClose size={15} /> Stop
                    </>
                  ) : (
                    <>
                      <IconDownload size={15} /> Save video
                    </>
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
