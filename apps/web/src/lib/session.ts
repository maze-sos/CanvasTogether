import type { AuthResponse, AuthUser } from "@rcic/shared";

const API = import.meta.env.VITE_API_URL as string;

const KEYS = {
  access: "rcic.access",
  refresh: "rcic.refresh",
  user: "rcic.user",
} as const;

type Listener = (user: AuthUser | null) => void;
const listeners = new Set<Listener>();

/** Subscribe to sign-in/out so the shell can react without polling. */
export function onSessionChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  const user = getUser();
  for (const fn of listeners) fn(user);
}

export function getUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(KEYS.user);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function isRegistered(): boolean {
  const user = getUser();
  return Boolean(user && user.isGuest === false);
}

export function getAccessToken(): string | null {
  return localStorage.getItem(KEYS.access);
}

function storeAuth(res: AuthResponse) {
  localStorage.setItem(KEYS.access, res.accessToken);
  localStorage.setItem(KEYS.refresh, res.refreshToken);
  localStorage.setItem(KEYS.user, JSON.stringify(res.user));
  emit();
}

export function setStoredUser(user: AuthUser) {
  localStorage.setItem(KEYS.user, JSON.stringify(user));
  emit();
}

export function clearSession() {
  for (const k of Object.values(KEYS)) localStorage.removeItem(k);
  emit();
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

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    message?: string | string[];
  } | null;
  const msg = Array.isArray(body?.message) ? body?.message[0] : body?.message;
  return msg ?? fallback;
}

async function postAuth(
  path: string,
  body: unknown,
  fallbackError: string,
  withBearer = false,
): Promise<AuthResponse> {
  const token = withBearer ? getAccessToken() : null;
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res, fallbackError));
  const auth = (await res.json()) as AuthResponse;
  storeAuth(auth);
  return auth;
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
  const auth = await postAuth("/auth/guest", { username }, "Could not sign in");
  return auth.user;
}

/**
 * Sends the current access token so the server can upgrade an existing guest
 * account in place rather than stranding the rooms and uploads it already owns.
 */
export async function register(input: {
  email: string;
  username: string;
  password: string;
}): Promise<AuthUser> {
  const auth = await postAuth(
    "/auth/register",
    input,
    "Could not create your account",
    true,
  );
  return auth.user;
}

export async function login(
  email: string,
  password: string,
): Promise<AuthUser> {
  const auth = await postAuth(
    "/auth/login",
    { email, password },
    "Could not sign in",
  );
  return auth.user;
}

export async function logout(): Promise<void> {
  const refreshToken = localStorage.getItem(KEYS.refresh);
  if (refreshToken) {
    // Revoke server-side too, so a copied token can't outlive the sign-out.
    await fetch(`${API}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => undefined);
  }
  clearSession();
}

/** True when we have a user identity that is valid or refreshable. */
export async function hasSession(): Promise<boolean> {
  if (!getUser()) return false;
  return (await getFreshAccessToken()) !== null;
}
