import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BrandMark } from "../components/BrandMark";
import { PasswordField } from "../components/PasswordField";
import { login } from "../lib/session";

export function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Somewhere sent us here to sign in; go back there afterwards.
  const next = params.get("next") ?? "/dashboard";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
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
        <h1>Welcome back</h1>
        <p className="muted">Sign in to reach your projects and files.</p>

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

        <PasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          required
          placeholder="Your password"
        />

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button className="btn primary big" type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>

        <p className="auth-alt">
          New here? <Link to="/register">Create an account</Link>
        </p>
        <p className="auth-alt">
          <Link to="/">Or start a canvas without one</Link>
        </p>
      </form>
    </div>
  );
}
