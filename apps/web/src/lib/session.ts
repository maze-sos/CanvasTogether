import type { AuthResponse, AuthUser } from "@rcic/shared";

const API = import.meta.env.VITE_API_URL as string;

const KEYS = {
  access: "rcic.access",
  refresh: "rcic.refresh",
  user: "rcic.user",
} as const;

export function getUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(KEYS.user);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(KEYS.access);
}

function storeAuth(res: AuthResponse) {
  localStorage.setItem(KEYS.access, res.accessToken);
  localStorage.setItem(KEYS.refresh, res.refreshToken);
  localStorage.setItem(KEYS.user, JSON.stringify(res.user));
}

export function clearSession() {
  for (const k of Object.values(KEYS)) localStorage.removeItem(k);
}

function decodeExp(token: string): number {
  try {
    return (
      (JSON.parse(atob(token.split(".")[1])) as { exp: number }).exp * 1000
    );
  } catch {
    return 0;
  }
}

let refreshing: Promise<boolean> | null = null;

/** Rotate tokens using the stored refresh token. Single-flight. */
export async function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const refreshToken = localStorage.getItem(KEYS.refresh);
    if (!refreshToken) return false;
    try {
      const res = await fetch(`${API}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        if (res.status === 401) clearSession();
        return false;
      }
      storeAuth((await res.json()) as AuthResponse);
      return true;
    } catch {
      return false; // offline — keep tokens, retry later
    }
  })();
  const out = await refreshing;
  refreshing = null;
  return out;
}

/**
 * Valid access token, silently refreshing when it is expired or close to it.
 * Used by both the REST client and the Hocuspocus provider's async token.
 */
export async function getFreshAccessToken(): Promise<string | null> {
  const token = getAccessToken();
  if (token && decodeExp(token) - Date.now() > 60_000) return token;
  await refreshSession();
  return getAccessToken();
}

export async function loginAsGuest(username: string): Promise<AuthUser> {
  const res = await fetch(`${API}/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const msg = Array.isArray(body?.message) ? body?.message[0] : body?.message;
    throw new Error(msg ?? "Could not sign in");
  }
  const auth = (await res.json()) as AuthResponse;
  storeAuth(auth);
  return auth.user;
}

/** True when we have a user identity that is valid or refreshable. */
export async function hasSession(): Promise<boolean> {
  if (!getUser()) return false;
  return (await getFreshAccessToken()) !== null;
}
