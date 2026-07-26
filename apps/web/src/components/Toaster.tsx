import { useStore } from "../store";
import { IconCheck, IconClose } from "./icons";

/**
 * Single-slot toast with a live region. Previously errors and confirmations
 * were visually identical and neither was announced to assistive tech, so a
 * failed upload was indistinguishable from a successful one if you weren't
 * looking at that corner of the screen.
 */
export function Toaster() {
  const toast = useStore((s) => s.toast);

  return (
    <div
      className="toast-region"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {toast && (
        <div className={`toast toast-${toast.kind}`} key={toast.id}>
          {toast.kind === "success" && <IconCheck size={15} />}
          {toast.kind === "error" && <IconClose size={15} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
