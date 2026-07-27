import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { AuthUser } from "@rcic/shared";
import { USER_COLORS } from "@rcic/shared";
import { AppShell } from "../components/AppShell";
import { PasswordField } from "../components/PasswordField";
import { ThemeToggle } from "../components/ThemeToggle";
import { IconCheck } from "../components/icons";
import { api } from "../lib/api";
import { getUser, logout } from "../lib/session";

export function Settings() {
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthUser | null>(getUser);
  const [username, setUsername] = useState(user?.username ?? "");
  const [color, setColor] = useState(user?.color ?? USER_COLORS[0]);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    // The cached copy can be stale (another tab, another device).
    void api
      .me()
      .then((fresh) => {
        setUser(fresh);
        setUsername(fresh.username);
        setColor(fresh.color);
      })
      .catch(() => undefined);
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    setProfileError(null);
    try {
      const updated = await api.updateProfile({
        username: username.trim(),
        color,
      });
      setUser(updated);
      setProfileMsg("Saved");
    } catch (err) {
      setProfileError((err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    setPwMsg(null);
    setPwError(null);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      // The server revokes every other session on a password change, so say so.
      setPwMsg("Password changed — other devices have been signed out");
    } catch (err) {
      setPwError((err as Error).message);
    } finally {
      setSavingPw(false);
    }
  };

  const signOut = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <button
            type="button"
            className="btn ghost back-btn"
            style={{ marginBottom: 12 }}
            onClick={() => navigate(-1)}
            title="Return to previous page"
          >
            ← Back
          </button>
          <h1>Account Settings</h1>
          <p className="muted">{user?.email ?? "No email on this account"}</p>
        </div>
      </div>

      <div className="settings-grid">
        <section className="settings-card">
          <h2>Profile</h2>
          <p className="muted">
            Your name and colour are what collaborators see on the canvas.
          </p>
          <form onSubmit={(e) => void saveProfile(e)}>
            <label className="field">
              <span>Display name</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={2}
                maxLength={24}
                required
              />
            </label>

            <fieldset className="field">
              <legend>Cursor colour</legend>
              <div className="swatch-row">
                {USER_COLORS.map((c) => (
                  <button
                    type="button"
                    key={c}
                    className={`swatch ${color === c ? "active" : ""}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                    aria-label={`Use colour ${c}`}
                    aria-pressed={color === c}
                  >
                    {color === c && <IconCheck size={14} />}
                  </button>
                ))}
              </div>
            </fieldset>

            {profileError && (
              <p className="form-error" role="alert">
                {profileError}
              </p>
            )}
            {profileMsg && (
              <p className="form-ok" role="status">
                {profileMsg}
              </p>
            )}
            <button
              className="btn primary"
              type="submit"
              disabled={savingProfile}
            >
              {savingProfile ? "Saving…" : "Save profile"}
            </button>
          </form>
        </section>

        <section className="settings-card">
          <h2>Password</h2>
          <p className="muted">
            Changing it signs out every other device on this account.
          </p>
          <form onSubmit={(e) => void savePassword(e)}>
            <PasswordField
              label="Current password"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              required
            />
            <PasswordField
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              minLength={8}
              required
              hint="8 characters or more."
            />

            {pwError && (
              <p className="form-error" role="alert">
                {pwError}
              </p>
            )}
            {pwMsg && (
              <p className="form-ok" role="status">
                {pwMsg}
              </p>
            )}
            <button className="btn primary" type="submit" disabled={savingPw}>
              {savingPw ? "Changing…" : "Change password"}
            </button>
          </form>
        </section>

        <section className="settings-card">
          <h2>Appearance</h2>
          <p className="muted">
            Applies to the site and your dashboard. The canvas stays dark so
            your work is the brightest thing on screen.
          </p>
          <ThemeToggle />
        </section>

        <section className="settings-card">
          <h2>Session</h2>
          <p className="muted">
            Signing out revokes this device&apos;s token on the server, not just
            in this browser.
          </p>
          <button className="btn danger" onClick={() => void signOut()}>
            Sign out
          </button>
        </section>
      </div>
    </AppShell>
  );
}
