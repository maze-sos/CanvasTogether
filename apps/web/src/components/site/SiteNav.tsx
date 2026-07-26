import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { AuthUser } from "@rcic/shared";
import { getUser, isRegistered, onSessionChange } from "../../lib/session";
import { BrandMark } from "../BrandMark";
import { ThemeToggle } from "../ThemeToggle";

/** Public-site header. Shared by the landing page and the other public pages. */
export function SiteNav() {
  const [user, setUser] = useState<AuthUser | null>(getUser);
  useEffect(() => onSessionChange(setUser), []);
  const signedIn = Boolean(user) && isRegistered();

  return (
    <header className="site-nav">
      <div className="site-nav-inner">
        <Link
          to="/"
          className="site-nav-brand"
          aria-label="CanvasTogether home"
        >
          <BrandMark size={28} />
        </Link>

        <nav className="site-nav-links" aria-label="Main">
          <a href="/#features">Features</a>
          <Link to="/tutorials">Tutorials</Link>
        </nav>

        <div className="site-nav-actions">
          <ThemeToggle compact />
          {signedIn ? (
            <Link className="btn primary" to="/dashboard">
              Open dashboard
            </Link>
          ) : (
            <>
              <Link className="btn ghost" to="/login">
                Sign in
              </Link>
              <Link className="btn primary" to="/register">
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
