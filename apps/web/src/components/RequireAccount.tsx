import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { hasSession, isRegistered } from "../lib/session";

/**
 * Gate for the dashboard pages. Guests are sent to sign-in with a `next` so
 * they land where they were trying to go — projects need a real account, but a
 * guest still has a valid session for canvases, so "signed in" is not enough on
 * its own.
 */
export function RequireAccount({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [state, setState] = useState<"checking" | "ok" | "denied">("checking");

  useEffect(() => {
    let cancelled = false;
    void hasSession().then((valid) => {
      if (cancelled) return;
      setState(valid && isRegistered() ? "ok" : "denied");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === "checking") {
    return (
      <div className="loading-screen">
        <div className="spinner" />
      </div>
    );
  }
  if (state === "denied") {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <>{children}</>;
}
