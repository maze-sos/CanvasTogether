import type Konva from "konva";
import { memo, useEffect, useRef, useState } from "react";
import { Ellipse, Group, Image as KImage, Line, Rect, Text } from "react-konva";
import type { CanvasObj } from "../yjs/objects";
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

interface Props {
  obj: CanvasObj;
  override?: { x: number; y: number; r: number };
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
] as const;

function sameObj(a: CanvasObj, b: CanvasObj): boolean {
  if (a === b) return true;
  if (a.id !== b.id) return false;
  for (const k of OBJ_FIELDS) if (a[k] !== b[k]) return false;
  return true;
}

function sameOverride(a?: Props["override"], b?: Props["override"]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.r === b.r;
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

function AudioBody({ obj, playing }: { obj: CanvasObj; playing: boolean }) {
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
        x={obj.h / 2}
        y={obj.h / 2}
        radiusX={obj.h / 3}
        radiusY={obj.h / 3}
        fill={playing ? "#ef4444" : "#10b981"}
      />
      {playing ? (
        <Group x={obj.h / 2 - 7} y={obj.h / 2 - 8}>
          <Rect width={5} height={16} fill="#fff" />
          <Rect x={9} width={5} height={16} fill="#fff" />
        </Group>
      ) : (
        <Line
          points={[
            obj.h / 2 - 5,
            obj.h / 2 - 9,
            obj.h / 2 - 5,
            obj.h / 2 + 9,
            obj.h / 2 + 10,
            obj.h / 2,
          ]}
          closed
          fill="#fff"
        />
      )}
      <Text
        x={obj.h}
        y={obj.h / 2 - 8}
        text="Voice note"
        fontSize={15}
        fill="#e5e7eb"
        width={obj.w - obj.h - 8}
        ellipsis
        wrap="none"
      />
    </>
  );
}

function ImageBody({ obj }: { obj: CanvasObj }) {
  const img = useLoadedImage(obj.url);
  if (!img) {
    return (
      <Rect
        width={obj.w}
        height={obj.h}
        fill="#e5e7eb"
        stroke="#9ca3af"
        dash={[6, 4]}
      />
    );
  }
  return <KImage image={img} width={obj.w} height={obj.h} />;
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

  const toggleAudio = () => {
    if (obj.type !== "audio" || !obj.url) return;
    let a = audioElements.get(obj.id);
    if (!a) {
      a = new Audio(obj.url);
      a.onended = () => setPlaying(false);
      audioElements.set(obj.id, a);
    }
    if (a.paused) {
      void a.play();
      setPlaying(true);
    } else {
      a.pause();
      a.currentTime = 0;
      setPlaying(false);
    }
  };

  const x = override ? override.x : obj.x;
  const y = override ? override.y : obj.y;
  const rotation = override ? override.r : obj.rotation;

  return (
    <Group
      ref={ref}
      id={obj.id}
      name="obj"
      x={x}
      y={y}
      rotation={rotation}
      draggable={draggable && !editing}
      opacity={editing ? 0.3 : 1}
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
          width={obj.w}
          height={obj.h}
          fill={obj.fill}
          stroke={obj.stroke}
          strokeWidth={2}
          cornerRadius={6}
        />
      )}
      {obj.type === "shape" && obj.shape === "ellipse" && (
        <Ellipse
          x={obj.w / 2}
          y={obj.h / 2}
          radiusX={obj.w / 2}
          radiusY={obj.h / 2}
          fill={obj.fill}
          stroke={obj.stroke}
          strokeWidth={2}
        />
      )}
      {obj.type === "shape" && obj.shape === "triangle" && (
        <Line
          points={[obj.w / 2, 0, obj.w, obj.h, 0, obj.h]}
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
          width={obj.w}
          fontFamily="Inter, system-ui, sans-serif"
        />
      )}
      {obj.type === "sticky" && (
        <>
          <Rect
            width={obj.w}
            height={obj.h}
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
            width={obj.w - 20}
            height={obj.h - 20}
            text={obj.text || "Double-click to write"}
            fontSize={obj.fontSize}
            fill="#111827"
            fontFamily="Inter, system-ui, sans-serif"
            wrap="word"
            ellipsis
          />
        </>
      )}
      {obj.type === "image" && <ImageBody obj={obj} />}
      {obj.type === "audio" && <AudioBody obj={obj} playing={playing} />}
    </Group>
  );
}, propsEqual);
