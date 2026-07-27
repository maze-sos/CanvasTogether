import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BrandMark } from "../components/BrandMark";
import { PasswordField } from "../components/PasswordField";
import { getUser, register } from "../lib/session";

export function Register() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const existing = getUser();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState(
    existing?.isGuest ? existing.username : "",
  );
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = params.get("next") ?? "/dashboard";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await register({ email, username, password });
      navigate(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-nav">
        <button
          type="button"
          className="btn ghost back-btn"
          onClick={() => navigate(-1)}
          title="Return to previous page"
        >
          ← Back
        </button>
      </div>
      <form className="auth-card" onSubmit={(e) => void submit(e)}>
        <Link to="/" title="Go to home" className="auth-logo-link">
          <BrandMark size={34} />
        </Link>
        <h1>Create your account</h1>
        <p className="muted">
          Projects, files and shared canvases — free while it&apos;s in the
          making.
        </p>

        {existing?.isGuest && (
          <p className="auth-note">
            You&apos;re signed in as <b>{existing.username}</b>. Registering
            keeps the canvases you&apos;ve already made.
          </p>
        )}

        <label className="field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </label>

        <label className="field">
          <span>Display name</span>
          <input
            type="text"
            autoComplete="nickname"
            required
            minLength={2}
            maxLength={24}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="What collaborators will see"
          />
        </label>

        <PasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={8}
          required
          placeholder="At least 8 characters"
          hint="8 characters or more. A short phrase beats a scrambled word."
        />

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button className="btn primary big" type="submit" disabled={busy}>
          {busy ? "Creating…" : "Create account"}
        </button>

        <p className="auth-alt">
          Already have one? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
