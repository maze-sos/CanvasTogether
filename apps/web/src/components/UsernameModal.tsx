import { useState } from "react";
import { Link } from "react-router-dom";
import { loginAsGuest } from "../lib/session";
import { Modal } from "./Modal";

interface Props {
  onDone: () => void;
  title?: string;
}

export function UsernameModal({ onDone, title }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy || name.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await loginAsGuest(name.trim());
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    // Mandatory: there is nothing behind this to go back to — dismissing it
    // would leave the canvas with no identity to attribute edits to.
    <Modal title={title ?? "Pick a name to join"} mandatory width={400}>
      <p className="muted">No account needed — just a name others will see.</p>
      <label className="field">
        <span className="sr-only">Your name</span>
        <input
          autoFocus
          placeholder="Your name"
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="btn primary big"
        disabled={name.trim().length < 2 || busy}
        onClick={() => void submit()}
      >
        {busy ? "Joining…" : "Continue"}
      </button>
      <p className="auth-alt">
        Have an account? <Link to="/login">Sign in</Link>
      </p>
    </Modal>
  );
}
