import { useState } from "react";
import { loginAsGuest } from "../lib/session";

interface Props {
  onDone: () => void;
  title?: string;
}

export function UsernameModal({ onDone, title }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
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
    <div className="modal-backdrop">
      <div className="modal">
        <h2>{title ?? "Pick a name to join"}</h2>
        <p className="muted">
          No account needed — just a name others will see.
        </p>
        <input
          autoFocus
          placeholder="Your name"
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim().length >= 2) void submit();
          }}
        />
        {error && <p className="error">{error}</p>}
        <button
          className="btn primary"
          disabled={name.trim().length < 2 || busy}
          onClick={() => void submit()}
        >
          {busy ? "Joining…" : "Continue"}
        </button>
      </div>
    </div>
  );
}
