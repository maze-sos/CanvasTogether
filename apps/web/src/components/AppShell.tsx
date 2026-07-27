import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import type { AuthUser } from "@rcic/shared";
import { getUser, logout, onSessionChange } from "../lib/session";
import { BrandMark } from "./BrandMark";
import { IconFolder, IconLogout, IconSettings, IconFile } from "./icons";

/**
 * Chrome for the signed-in pages (dashboard, project, settings, tutorials).
 * Features a persistent desktop sidebar with active tab highlighting.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<AuthUser | null>(getUser);

  useEffect(() => onSessionChange(setUser), []);

  const signOut = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  const isProjectsActive =
    location.pathname === "/dashboard" || location.pathname.startsWith("/p/");
  const isTutorialsActive = location.pathname === "/tutorials";
  const isSettingsActive = location.pathname === "/settings";

  return (
    <div className="app-shell-container">
      <aside className="app-sidebar">
        <div className="app-sidebar-header">
          <Link to="/dashboard" className="app-sidebar-logo" aria-label="Dashboard">
            <BrandMark size={28} />
            <span className="brand-title">CanvasTogether</span>
          </Link>
        </div>

        <nav className="app-sidebar-nav">
          <NavLink
            to="/dashboard"
            className={`sidebar-item ${isProjectsActive ? "active" : ""}`}
          >
            <IconFolder size={18} />
            <span>Projects</span>
          </NavLink>
          <NavLink
            to="/tutorials"
            className={`sidebar-item ${isTutorialsActive ? "active" : ""}`}
          >
            <IconFile size={18} />
            <span>Tutorials</span>
          </NavLink>
          <NavLink
            to="/settings"
            className={`sidebar-item ${isSettingsActive ? "active" : ""}`}
          >
            <IconSettings size={18} />
            <span>Account Settings</span>
          </NavLink>
        </nav>

        <div className="app-sidebar-footer">
          <div className="account-user-card">
            <span
              className="avatar"
              style={{ background: user?.color ?? "var(--accent)" }}
            >
              {(user?.username ?? "?").slice(0, 2).toUpperCase()}
            </span>
            <div className="user-info">
              <span className="user-name">{user?.username ?? "Account"}</span>
              <span className="user-email">{user?.email ?? "Guest session"}</span>
            </div>
            <button
              className="btn icon-only ghost"
              title="Sign out"
              onClick={() => void signOut()}
            >
              <IconLogout size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="app-body">
        <header className="mobile-app-bar">
          <Link to="/dashboard" className="app-bar-brand">
            <BrandMark size={24} />
          </Link>
          <div className="mobile-nav-links">
            <Link
              to="/dashboard"
              className={isProjectsActive ? "active" : ""}
            >
              Projects
            </Link>
            <Link
              to="/tutorials"
              className={isTutorialsActive ? "active" : ""}
            >
              Tutorials
            </Link>
            <Link
              to="/settings"
              className={isSettingsActive ? "active" : ""}
            >
              Account
            </Link>
          </div>
        </header>
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
