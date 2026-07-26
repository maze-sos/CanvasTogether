import type { CanvasObj } from "../yjs/objects";

/**
 * A tiny inspection surface for the end-to-end drills, so a test can ask "what
 * does this client currently believe" without reaching into React internals or
 * scraping pixels.
 *
 * Development builds only — `import.meta.env.DEV` is statically false in a
 * production bundle, so the whole thing is dropped at build time.
 */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DevSnapshot {
  objects: () => CanvasObj[];
  /** Width an in-flight peer gesture is currently drawing at, if any. */
  previewWidth: () => number | null;
  /** How many objects are outlined as selected by other people. */
  peerSelectionCount: () => number;
  /**
   * Screen-space box of an object, so a test can aim at a real transform handle
   * instead of assuming the viewport never moved. It does move — opening a room
   * fits the view to its contents.
   */
  screenRect: (id: string) => ScreenRect | null;
}

let snapshot: DevSnapshot | null = null;

export function publishDevSnapshot(next: DevSnapshot): void {
  if (!import.meta.env.DEV) return;
  snapshot = next;
  (window as unknown as { __rcic?: DevSnapshot }).__rcic = {
    objects: () => snapshot?.objects() ?? [],
    previewWidth: () => snapshot?.previewWidth() ?? null,
    peerSelectionCount: () => snapshot?.peerSelectionCount() ?? 0,
    screenRect: (id) => snapshot?.screenRect(id) ?? null,
  };
}
