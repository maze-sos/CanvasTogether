import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { AuthUser } from "@rcic/shared";
import { getUser, logout, onSessionChange } from "../lib/session";
import { BrandMark } from "./BrandMark";
import { IconLogout, IconSettings } from "./icons";

/**
 * Chrome for the signed-in pages (dashboard, project, settings). The canvas
 * deliberately does not use this — it has its own edge-to-edge chrome.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthUser | null>(getUser);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => onSessionChange(setUser), []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".account-menu-wrap")) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const signOut = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  return (
    <div className="app-shell">
      <header className="app-bar">
        <Link to="/dashboard" className="app-bar-brand" aria-label="Dashboard">
          <BrandMark size={28} withName />
        </Link>

        <div className="account-menu-wrap">
          <button
            className="account-trigger"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
          >
            <span
              className="avatar"
              style={{ background: user?.color ?? "var(--accent)" }}
              aria-hidden
            >
              {(user?.username ?? "?").slice(0, 2).toUpperCase()}
            </span>
            <span className="account-name">{user?.username ?? "Account"}</span>
          </button>

          {menuOpen && (
            <div className="account-menu" role="menu">
              <div className="account-menu-head">
                <b>{user?.username}</b>
                <span className="muted">{user?.email ?? "Guest session"}</span>
              </div>
              <Link
                to="/settings"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
              >
                <IconSettings size={15} /> Account settings
              </Link>
              <button role="menuitem" onClick={() => void signOut()}>
                <IconLogout size={15} /> Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}
