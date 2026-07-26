import { create } from "zustand";

/**
 * UI state for the canvas.
 *
 * Read it one field at a time — `useStore((s) => s.tool)` — never as a whole
 * object. Destructuring the store subscribes the component to *every* field, so
 * a cursor moving at 30Hz (which updates peers and, through them, anything
 * touching the store) re-rendered the toolbar, top bar, minimap and style panel
 * along with it. Setters are created once and keep their identity forever, so
 * selecting them costs nothing.
 */

export type Tool =
  | "select"
  | "pan"
  | "rect"
  | "ellipse"
  | "triangle"
  | "text"
  | "sticky"
  | "image"
  | "audio"
  | "physics"
  | "force";

export interface Viewport {
  x: number; // stage offset (screen px)
  y: number;
  scale: number;
}

export type ConnState = "connecting" | "connected" | "offline";

interface PhysicsOverride {
  x: number;
  y: number;
  r: number;
}

interface UIState {
  tool: Tool;
  viewport: Viewport;
  selection: string[];
  editingId: string | null;
  conn: ConnState;
  synced: boolean;
  followClientId: number | null;
  physicsOverrides: Record<string, PhysicsOverride>;
  toast: Toast | null;
  replayOpen: boolean;

  setTool: (t: Tool) => void;
  setViewport: (v: Viewport) => void;
  setSelection: (ids: string[]) => void;
  setEditingId: (id: string | null) => void;
  setConn: (c: ConnState) => void;
  setSynced: (s: boolean) => void;
  setFollow: (clientId: number | null) => void;
  setPhysicsOverrides: (o: Record<string, PhysicsOverride>) => void;
  showToast: (msg: string, kind?: ToastKind) => void;
  setReplayOpen: (open: boolean) => void;
}

/**
 * Toasts carry a kind so failures don't look identical to confirmations, and an
 * id so repeating the same message still re-announces it to screen readers.
 */
export type ToastKind = "info" | "success" | "error";

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let toastSeq = 0;

export const useStore = create<UIState>((set) => ({
  tool: "select",
  viewport: { x: 0, y: 0, scale: 1 },
  selection: [],
  editingId: null,
  conn: "connecting",
  synced: false,
  followClientId: null,
  physicsOverrides: {},
  toast: null,
  replayOpen: false,

  setTool: (tool) => set({ tool, editingId: null }),
  setViewport: (viewport) => set({ viewport }),
  setSelection: (selection) => set({ selection }),
  setEditingId: (editingId) => set({ editingId }),
  setConn: (conn) => set({ conn }),
  setSynced: (synced) => set({ synced }),
  setFollow: (followClientId) => set({ followClientId }),
  setPhysicsOverrides: (physicsOverrides) => set({ physicsOverrides }),
  setReplayOpen: (replayOpen) => set({ replayOpen }),
  showToast: (message: string, kind: ToastKind = "info") => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: { id: ++toastSeq, message, kind } });
    // Errors stay long enough to actually read.
    const ms = kind === "error" ? 6000 : 3500;
    toastTimer = setTimeout(() => set({ toast: null }), ms);
  },
}));

/** Screen → world coordinates. */
export function toWorld(v: Viewport, sx: number, sy: number) {
  return { x: (sx - v.x) / v.scale, y: (sy - v.y) / v.scale };
}

/** World → screen coordinates. */
export function toScreen(v: Viewport, wx: number, wy: number) {
  return { x: wx * v.scale + v.x, y: wy * v.scale + v.y };
}

export function visibleWorldBounds(v: Viewport, width: number, height: number) {
  const tl = toWorld(v, 0, 0);
  const br = toWorld(v, width, height);
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
}
