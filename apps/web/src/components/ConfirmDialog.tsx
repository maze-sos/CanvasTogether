import { useState } from "react";
import { Modal } from "./Modal";

interface Props {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  /** Styles the confirm button as destructive and, when set, demands the typed word. */
  destructive?: boolean;
  /** Require the user to type this exact text before confirming. */
  typeToConfirm?: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}

/**
 * Replaces `window.confirm` for destructive actions.
 *
 * The native dialog can't be styled, can't be labelled properly, reads
 * identically for "delete a draft" and "delete everything", and on some
 * browsers is suppressed entirely — none of which is acceptable for the only
 * thing standing between a user and a deleted canvas.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  destructive = false,
  typeToConfirm,
  onConfirm,
  onCancel,
}: Props) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = !typeToConfirm || typed.trim() === typeToConfirm;

  const run = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      onClose={onCancel}
      width={440}
      footer={
        <>
          <button className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className={`btn ${destructive ? "danger" : "primary"}`}
            onClick={() => void run()}
            disabled={!ready || busy}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      <div className="confirm-body">{body}</div>

      {typeToConfirm && (
        <label className="field">
          <span>
            Type <b>{typeToConfirm}</b> to confirm
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            aria-label={`Type ${typeToConfirm} to confirm`}
          />
        </label>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
