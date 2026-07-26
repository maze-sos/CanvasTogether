import Konva from "konva";
import { memo, useEffect, useRef, useState } from "react";
import { Ellipse, Group, Image as KImage, Line, Rect, Text } from "react-konva";
import { objectLabel, type CanvasObj } from "../yjs/objects";
import { useLoadedImage } from "./useLoadedImage";

export interface ObjectHandlers {
  onSelect: (id: string, additive: boolean) => void;
  onDragStart: (id: string) => void;
  onDragMove: (id: string, x: number, y: number) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  onDblClick: (id: string) => void;
  onPhysicsGrab: (
    id: string,
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => void;
  registerNode: (id: string, node: Konva.Node | null) => void;
}

/** Position/size to draw at instead of the document's, during a live gesture. */
export interface RenderOverride {
  x: number;
  y: number;
  r: number;
  w?: number;
  h?: number;
}

interface Props {
  obj: CanvasObj;
  override?: RenderOverride;
  draggable: boolean;
  physicsTool: boolean;
  editing: boolean;
  handlers: ObjectHandlers;
}

// readAll() manufactures fresh object literals on every Yjs change, so `obj`
// must be compared by VALUE or memo() never skips anything. Only the fields
// that affect rendered output are checked (createdBy is write-once metadata).
const OBJ_FIELDS = [
  "type",
  "x",
  "y",
  "w",
  "h",
  "rotation",
  "z",
  "fill",
  "stroke",
  "fontSize",
  "shape",
  "url",
  "physics",
  "text",
  "name",
  "locked",
  "opacity",
  "brightness",
  "contrast",
  "grayscale",
  "cropX",
  "cropY",
  "cropW",
  "cropH",
] as const;

function sameObj(a: CanvasObj, b: CanvasObj): boolean {
  if (a === b) return true;
  if (a.id !== b.id) return false;
  for (const k of OBJ_FIELDS) if (a[k] !== b[k]) return false;
  return true;
}

function sameOverride(a?: RenderOverride, b?: RenderOverride): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.x === b.x && a.y === b.y && a.r === b.r && a.w === b.w && a.h === b.h
  );
}

function propsEqual(prev: Props, next: Props): boolean {
  return (
    sameObj(prev.obj, next.obj) &&
    sameOverride(prev.override, next.override) &&
    prev.draggable === next.draggable &&
    prev.physicsTool === next.physicsTool &&
    prev.editing === next.editing &&
    prev.handlers === next.handlers
  );
}

const audioElements = new Map<string, HTMLAudioElement>();

function clockTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Voice note card: play/pause, a scrubbable progress bar and elapsed/total time.
 *
 * The bar is driven by direct Konva mutation from the audio element's
 * `timeupdate`, not React state — a note playing at four updates a second would
 * otherwise re-render this component (and re-run its memo comparison) for the
 * whole length of the clip.
 *
 * Playback is deliberately local: hearing a recording is a personal act, and
 * broadcasting it would start audio in other people's headphones.
 */
function AudioBody({
  obj,
  playing,
  label,
  onSeek,
}: {
  obj: CanvasObj;
  playing: boolean;
  label: string;
  onSeek: (ratio: number) => void;
}) {
  const fillRef = useRef<Konva.Rect>(null);
  const timeRef = useRef<Konva.Text>(null);

  const pad = 10;
  const btn = Math.min(34, obj.h - 18);
  const btnX = pad + btn / 2;
  const btnY = obj.h / 2;
  const barX = pad + btn + 12;
  const barW = Math.max(20, obj.w - barX - pad - 44);
  const barY = obj.h - 18;

  // Subscribe to the element that is already playing this object, if any.
  useEffect(() => {
    const audio = audioElements.get(obj.id);
    if (!audio) return;
    const onTime = () => {
      const ratio = audio.duration ? audio.currentTime / audio.duration : 0;
      fillRef.current?.width(Math.max(0, Math.min(1, ratio)) * barW);
      timeRef.current?.text(
        `${clockTime(audio.currentTime)} / ${clockTime(audio.duration)}`,
      );
      fillRef.current?.getLayer()?.batchDraw();
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onTime);
    onTime();
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onTime);
    };
  }, [obj.id, playing, barW]);

  return (
    <>
      <Rect
        width={obj.w}
        height={obj.h}
        fill="#1f2937"
        stroke={obj.stroke}
        cornerRadius={12}
      />
      <Ellipse
        x={btnX}
        y={btnY}
        radiusX={btn / 2}
        radiusY={btn / 2}
        fill={playing ? "#ef4444" : "#10b981"}
      />
      {playing ? (
        <Group x={btnX - 6} y={btnY - 7}>
          <Rect width={4} height={14} fill="#fff" cornerRadius={1} />
          <Rect x={8} width={4} height={14} fill="#fff" cornerRadius={1} />
        </Group>
      ) : (
        <Line
          points={[btnX - 4, btnY - 8, btnX - 4, btnY + 8, btnX + 9, btnY]}
          closed
          fill="#fff"
        />
      )}

      <Text
        x={barX}
        y={10}
        text={label}
        fontSize={13}
        fontStyle="600"
        fill="#e5e7eb"
        width={obj.w - barX - pad}
        ellipsis
        wrap="none"
      />

      {/* Scrub track — click anywhere along it to seek. */}
      <Rect
        x={barX}
        y={barY}
        width={barW}
        height={5}
        cornerRadius={3}
        fill="#374151"
        onMouseDown={(e) => {
          e.cancelBubble = true;
          const local = e.target.getRelativePointerPosition();
          if (local) onSeek((local.x - barX) / barW);
        }}
        onTouchStart={(e) => {
          e.cancelBubble = true;
          const local = e.target.getRelativePointerPosition();
          if (local) onSeek((local.x - barX) / barW);
        }}
      />
      <Rect
        ref={fillRef}
        x={barX}
        y={barY}
        width={0}
        height={5}
        cornerRadius={3}
        fill="#10b981"
        listening={false}
      />
      <Text
        ref={timeRef}
        x={barX + barW + 8}
        y={barY - 4}
        text="0:00 / --:--"
        fontSize={10}
        fill="#9ca3af"
        listening={false}
      />
    </>
  );
}

/**
 * Images, with crop and adjustment filters.
 *
 * Konva filters only apply to a cached node, and caching rasterises the node to
 * an offscreen canvas — expensive, and wasteful for the common case of an
 * untouched photo. So the cache is created only when an adjustment is actually
 * non-default, and refreshed when one changes.
 */
function ImageBody({ obj, dragging }: { obj: CanvasObj; dragging: boolean }) {
  const img = useLoadedImage(obj.url);
  const ref = useRef<Konva.Image>(null);

  const adjusted =
    obj.brightness !== 0 || obj.contrast !== 0 || obj.grayscale > 0;

  useEffect(() => {
    const node = ref.current;
    if (!node || !img) return;
    // Re-caching every frame of a drag would stall the gesture; the filter
    // simply pauses while the object is moving and returns when it settles.
    if (!adjusted || dragging) {
      node.clearCache();
      node.filters([]);
      node.getLayer()?.batchDraw();
      return;
    }
    const filters: (typeof Konva.Filters.Brighten)[] = [];
    if (obj.brightness !== 0) filters.push(Konva.Filters.Brighten);
    if (obj.contrast !== 0) filters.push(Konva.Filters.Contrast);
    if (obj.grayscale > 0) filters.push(Konva.Filters.Grayscale);
    node.filters(filters);
    node.brightness(obj.brightness);
    node.contrast(obj.contrast);
    node.cache();
    node.getLayer()?.batchDraw();
  }, [
    img,
    adjusted,
    dragging,
    obj.brightness,
    obj.contrast,
    obj.grayscale,
    obj.w,
    obj.h,
    obj.cropX,
    obj.cropY,
    obj.cropW,
    obj.cropH,
  ]);

  if (!img) {
    return (
      <Rect
        width={obj.w}
        height={obj.h}
        fill="#e5e7eb"
        stroke="#9ca3af"
        dash={[6, 4]}
        cornerRadius={4}
      />
    );
  }

  const cropped = obj.cropW > 0 && obj.cropH > 0;
  return (
    <KImage
      ref={ref}
      image={img}
      width={obj.w}
      height={obj.h}
      {...(cropped
        ? {
            crop: {
              x: obj.cropX,
              y: obj.cropY,
              width: obj.cropW,
              height: obj.cropH,
            },
          }
        : {})}
    />
  );
}

export const CanvasObject = memo(function CanvasObject({
  obj,
  override,
  draggable,
  physicsTool,
  editing,
  handlers,
}: Props) {
  const ref = useRef<Konva.Group>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    handlers.registerNode(obj.id, ref.current);
    return () => handlers.registerNode(obj.id, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obj.id]);

  // Stop audio element when component unmounts.
  useEffect(() => {
    return () => {
      const a = audioElements.get(obj.id);
      if (a) {
        a.pause();
        audioElements.delete(obj.id);
      }
    };
  }, [obj.id]);

  const audioFor = () => {
    let a = audioElements.get(obj.id);
    if (!a) {
      a = new Audio(obj.url);
      a.onended = () => setPlaying(false);
      audioElements.set(obj.id, a);
    }
    return a;
  };

  const toggleAudio = () => {
    if (obj.type !== "audio" || !obj.url) return;
    const a = audioFor();
    if (a.paused) {
      void a.play();
      setPlaying(true);
    } else {
      // Pause, don't rewind: the progress bar makes the position visible now,
      // so throwing it away on every pause would be actively unhelpful.
      a.pause();
      setPlaying(false);
    }
  };

  const seekAudio = (ratio: number) => {
    if (obj.type !== "audio" || !obj.url) return;
    const a = audioFor();
    const clamped = Math.max(0, Math.min(1, ratio));
    if (Number.isFinite(a.duration)) a.currentTime = clamped * a.duration;
  };

  const x = override ? override.x : obj.x;
  const y = override ? override.y : obj.y;
  const rotation = override ? override.r : obj.rotation;
  // A peer mid-resize streams w/h; fall back to the document otherwise.
  const shown: CanvasObj =
    override?.w !== undefined && override.h !== undefined
      ? { ...obj, w: override.w, h: override.h }
      : obj;

  /**
   * Hover feedback is applied straight to the Konva node rather than through
   * React state: pointer movement across a busy board would otherwise re-render
   * a component per object crossed, on every crossing.
   */
  const setHover = (on: boolean) => {
    const node = ref.current;
    if (!node || obj.locked) return;
    node.to({
      duration: 0.09,
      shadowColor: "#60a5fa",
      shadowBlur: on ? 16 : 0,
      shadowOpacity: on ? 0.75 : 0,
      easing: undefined,
    });
  };

  return (
    <Group
      ref={ref}
      id={obj.id}
      name="obj"
      x={x}
      y={y}
      rotation={rotation}
      draggable={draggable && !editing && !obj.locked}
      listening={!obj.locked}
      opacity={editing ? 0.3 : obj.opacity}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={(e) => {
        e.cancelBubble = true;
        if (obj.type === "audio") toggleAudio();
        handlers.onSelect(obj.id, e.evt.shiftKey);
      }}
      onTap={(e) => {
        e.cancelBubble = true;
        if (obj.type === "audio") toggleAudio();
        handlers.onSelect(obj.id, false);
      }}
      onDblClick={(e) => {
        e.cancelBubble = true;
        handlers.onDblClick(obj.id);
      }}
      onDblTap={(e) => {
        e.cancelBubble = true;
        handlers.onDblClick(obj.id);
      }}
      onMouseDown={(e) => {
        if (physicsTool) {
          e.cancelBubble = true;
          handlers.onPhysicsGrab(obj.id, e);
        }
      }}
      onTouchStart={(e) => {
        if (physicsTool) {
          e.cancelBubble = true;
          handlers.onPhysicsGrab(obj.id, e);
        }
      }}
      onDragStart={() => handlers.onDragStart(obj.id)}
      onDragMove={(e) =>
        handlers.onDragMove(obj.id, e.target.x(), e.target.y())
      }
      onDragEnd={(e) => handlers.onDragEnd(obj.id, e.target.x(), e.target.y())}
    >
      {obj.type === "shape" && obj.shape === "rect" && (
        <Rect
          width={shown.w}
          height={shown.h}
          fill={obj.fill}
          stroke={obj.stroke}
          strokeWidth={2}
          cornerRadius={6}
        />
      )}
      {obj.type === "shape" && obj.shape === "ellipse" && (
        <Ellipse
          x={shown.w / 2}
          y={shown.h / 2}
          radiusX={shown.w / 2}
          radiusY={shown.h / 2}
          fill={obj.fill}
          stroke={obj.stroke}
          strokeWidth={2}
        />
      )}
      {obj.type === "shape" && obj.shape === "triangle" && (
        <Line
          points={[shown.w / 2, 0, shown.w, shown.h, 0, shown.h]}
          closed
          fill={obj.fill}
          stroke={obj.stroke}
          strokeWidth={2}
        />
      )}
      {obj.type === "text" && (
        <Text
          text={obj.text || "Double-click to edit"}
          fontSize={obj.fontSize}
          fill={obj.fill === "#fde68a" ? "#111827" : obj.fill}
          width={shown.w}
          fontFamily="Inter, system-ui, sans-serif"
        />
      )}
      {obj.type === "sticky" && (
        <>
          <Rect
            width={shown.w}
            height={shown.h}
            fill={obj.fill}
            cornerRadius={4}
            shadowColor="#000"
            shadowBlur={10}
            shadowOpacity={0.25}
            shadowOffsetY={4}
          />
          <Text
            x={10}
            y={10}
            width={shown.w - 20}
            height={shown.h - 20}
            text={obj.text || "Double-click to write"}
            fontSize={obj.fontSize}
            fill="#111827"
            fontFamily="Inter, system-ui, sans-serif"
            wrap="word"
            ellipsis
          />
        </>
      )}
      {obj.type === "image" && (
        <ImageBody obj={shown} dragging={override !== undefined} />
      )}
      {obj.type === "audio" && (
        <AudioBody
          obj={shown}
          playing={playing}
          label={objectLabel(obj)}
          onSeek={seekAudio}
        />
      )}
    </Group>
  );
}, propsEqual);
