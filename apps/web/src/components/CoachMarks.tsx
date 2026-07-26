import { useEffect, useState } from "react";
import { IconChevronRight, IconClose } from "./icons";

const SEEN_KEY = "rcic.coached";

const STEPS = [
  {
    title: "Tools live on the left",
    body: "Pick a shape, sticky or text — or press its letter. Click once for a default size, or drag to draw it.",
    anchor: ".toolbar",
    place: "right",
  },
  {
    title: "Everything is listed here",
    body: "Rename an object by double-clicking it, hide or lock it, drag to reorder, and group things that belong together.",
    anchor: ".layers",
    place: "right",
  },
  {
    title: "Objects have weight",
    body: "Switch to the throw tool and fling something. It collides, settles, and lands in the same place for everyone.",
    anchor: ".toolbar",
    place: "right",
  },
  {
    title: "Rewind whenever you like",
    body: "The clock replays the whole session from the beginning — and can save it as a video.",
    anchor: ".topbar-right",
    place: "bottom",
  },
] as const;

export function hasSeenCoachMarks(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true; // storage blocked — don't nag on every load
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* not persistable; the tour just runs again next time */
  }
}

/**
 * First-run tour. Four steps, skippable, never shown again once dismissed.
 *
 * Positioned against real elements so it points at the thing it describes
 * rather than floating in the middle explaining the UI in the abstract.
 */
export function CoachMarks({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);

  const current = STEPS[step];

  useEffect(() => {
    const measure = () => {
      const el = document.querySelector(current.anchor);
      setBox(el ? el.getBoundingClientRect() : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [current.anchor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "Enter" || e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const finish = () => {
    markSeen();
    onDone();
  };
  const next = () => {
    if (step + 1 >= STEPS.length) finish();
    else setStep(step + 1);
  };

  // Anchor missing (narrow screen hides the tray) — skip to something visible.
  useEffect(() => {
    if (box === null && step < STEPS.length - 1) setStep(step + 1);
  }, [box, step]);
  if (!box) return null;

  const style: React.CSSProperties =
    current.place === "right"
      ? { left: box.right + 14, top: Math.max(70, box.top + 10) }
      : { right: 16, top: box.bottom + 12 };

  return (
    <div className="coach-layer" role="dialog" aria-label="Getting started">
      <div
        className="coach-spotlight"
        style={{
          left: box.left - 6,
          top: box.top - 6,
          width: box.width + 12,
          height: box.height + 12,
        }}
      />
      <div className="coach-card" style={style}>
        <div className="coach-head">
          <span className="coach-step">
            {step + 1} of {STEPS.length}
          </span>
          <button
            className="btn icon-only"
            onClick={finish}
            aria-label="Skip the tour"
            title="Skip"
          >
            <IconClose size={14} />
          </button>
        </div>
        <h3>{current.title}</h3>
        <p>{current.body}</p>
        <div className="coach-foot">
          <button className="btn" onClick={finish}>
            Skip
          </button>
          <button className="btn primary" onClick={next} autoFocus>
            {step + 1 === STEPS.length ? "Got it" : "Next"}
            {step + 1 < STEPS.length && <IconChevronRight size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
}
