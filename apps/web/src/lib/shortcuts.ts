/**
 * One source of truth for keyboard shortcuts, shared by the tutorials page and
 * the in-canvas cheat sheet so the two can never drift apart.
 */
export interface ShortcutGroup {
  title: string;
  items: { keys: string[]; label: string }[];
}

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Tools",
    items: [
      { keys: ["V"], label: "Select and move" },
      { keys: ["H"], label: "Pan the canvas" },
      { keys: ["R"], label: "Rectangle" },
      { keys: ["O"], label: "Ellipse" },
      { keys: ["T"], label: "Text" },
      { keys: ["S"], label: "Sticky note" },
      { keys: ["P"], label: "Throw (physics)" },
      { keys: ["F"], label: "Attract — hold Shift to repel" },
    ],
  },
  {
    title: "Navigating",
    items: [
      { keys: ["Space", "drag"], label: "Pan from any tool" },
      { keys: ["Scroll"], label: "Zoom in and out" },
      { keys: ["Pinch"], label: "Zoom on a trackpad or touch screen" },
      { keys: ["Esc"], label: "Clear selection, stop following" },
    ],
  },
  {
    title: "Editing",
    items: [
      { keys: ["Ctrl", "Z"], label: "Undo your own last change" },
      { keys: ["Ctrl", "Shift", "Z"], label: "Redo" },
      { keys: ["Ctrl", "D"], label: "Duplicate selection" },
      { keys: ["Delete"], label: "Delete selection" },
      { keys: ["Arrows"], label: "Nudge by 2px" },
      { keys: ["Shift", "Arrows"], label: "Nudge by 10px" },
      { keys: ["Shift", "click"], label: "Add to selection" },
      { keys: ["Double-click"], label: "Edit text on a note" },
    ],
  },
];
