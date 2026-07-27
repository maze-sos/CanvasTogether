import type { DashStyle } from "@rcic/shared";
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
  | "polygon"
  | "star"
  | "line"
  | "connector"
  | "arrow"
  | "text"
  | "sticky"
  | "image"
  | "audio"
  | "physics"
  | "force"
  | "section"
  | "thought"
  | "comment";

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

/** Config picked from a toolbar flyout, applied when the next shape of that
 * kind is drawn — e.g. picking "Dashed" in the line flyout, then drawing. */
export interface PendingShape {
  dash: DashStyle;
  sides: number;
  starPoints: number;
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
  pendingShape: PendingShape;
  /** World position clicked with the comment tool, awaiting the composer to
   * either post (creating the comment there) or cancel. */
  pendingCommentAt: { x: number; y: number } | null;
  commentsPanelOpen: boolean;
  openCommentId: string | null;

  setTool: (t: Tool) => void;
  setPendingShape: (p: Partial<PendingShape>) => void;
  setViewport: (v: Viewport) => void;
  setSelection: (ids: string[]) => void;
  setEditingId: (id: string | null) => void;
  setConn: (c: ConnState) => void;
  setSynced: (s: boolean) => void;
  setFollow: (clientId: number | null) => void;
  setPhysicsOverrides: (o: Record<string, PhysicsOverride>) => void;
  showToast: (msg: string, kind?: ToastKind) => void;
  setReplayOpen: (open: boolean) => void;
  setPendingCommentAt: (p: { x: number; y: number } | null) => void;
  setCommentsPanelOpen: (open: boolean) => void;
  setOpenCommentId: (id: string | null) => void;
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
  pendingShape: { dash: "solid", sides: 5, starPoints: 5 },
  pendingCommentAt: null,
  commentsPanelOpen: false,
  openCommentId: null,

  setTool: (tool) => set({ tool, editingId: null }),
  setViewport: (viewport) => set({ viewport }),
  setSelection: (selection) => set({ selection }),
  setEditingId: (editingId) => set({ editingId }),
  setConn: (conn) => set({ conn }),
  setSynced: (synced) => set({ synced }),
  setFollow: (followClientId) => set({ followClientId }),
  setPhysicsOverrides: (physicsOverrides) => set({ physicsOverrides }),
  setReplayOpen: (replayOpen) => set({ replayOpen }),
  setPendingShape: (p) =>
    set((s) => ({ pendingShape: { ...s.pendingShape, ...p } })),
  setPendingCommentAt: (pendingCommentAt) => set({ pendingCommentAt }),
  setCommentsPanelOpen: (commentsPanelOpen) => set({ commentsPanelOpen }),
  setOpenCommentId: (openCommentId) => set({ openCommentId }),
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
