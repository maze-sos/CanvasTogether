import { useEffect, useId, useRef } from "react";
import { IconClose } from "./icons";

interface Props {
  title: string;
  onClose?: () => void;
  /** Blocks Escape and backdrop dismissal — for modals that gate progress. */
  mandatory?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible dialog: labelled, focus-trapped, Escape-dismissable, and it hands
 * focus back where it came from on close. The app's modals previously had none
 * of that — Tab walked straight out of the dialog into the page behind it.
 */
export function Modal({
  title,
  onClose,
  mandatory = false,
  children,
  footer,
  width = 460,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    returnFocusTo.current = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    // Prefer the first real control; fall back to the dialog itself so screen
    // readers announce the title rather than leaving focus on the page behind.
    const first = node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();

    return () => returnFocusTo.current?.focus?.();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !mandatory) {
        e.stopPropagation();
        onClose?.();
        return;
      }
      if (e.key !== "Tab") return;

      const items = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
      ).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    // Capture phase so the canvas' global key handlers don't see these first.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [mandatory, onClose]);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (!mandatory && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={dialogRef}
        style={{ maxWidth: width }}
      >
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          {!mandatory && onClose && (
            <button
              className="btn icon-only"
              onClick={onClose}
              aria-label={`Close ${title}`}
            >
              <IconClose size={16} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
