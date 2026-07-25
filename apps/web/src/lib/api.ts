import type {
  HistoryResponse,
  PresignRequest,
  PresignResponse,
  RoomResponse,
} from "@rcic/shared";
import { getFreshAccessToken, refreshSession } from "./session";

const API = import.meta.env.VITE_API_URL as string;

async function request<T>(
  path: string,
  init: RequestInit = {},
  retried = false,
): Promise<T> {
  const token = await getFreshAccessToken();
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401 && !retried) {
    // Access token rejected — rotate once and retry.
    if (await refreshSession()) return request<T>(path, init, true);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const msg = Array.isArray(body?.message) ? body?.message[0] : body?.message;
    throw new Error(msg ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  createRoom: (name: string, idempotencyKey: string) =>
    request<RoomResponse>("/rooms", {
      method: "POST",
      body: JSON.stringify({ name }),
      headers: { "Idempotency-Key": idempotencyKey },
    }),

  getRoom: (slug: string) => request<RoomResponse>(`/rooms/${slug}`),

  history: (slug: string, cursor?: string) =>
    request<HistoryResponse>(
      `/rooms/${slug}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    ),

  presign: (req: PresignRequest) =>
    request<PresignResponse>("/uploads/presign", {
      method: "POST",
      body: JSON.stringify(req),
    }),

  /** Confirms a presigned upload actually landed; unconfirmed ones get GC'd. */
  completeUpload: (key: string) =>
    request<{ status: "ready"; size: number }>("/uploads/complete", {
      method: "POST",
      body: JSON.stringify({ key }),
    }),
};

/** Direct-to-storage upload via presigned PUT with a retry (Tier-2 graceful degradation). */
export async function uploadBlob(
  uploadUrl: string,
  blob: Blob,
  mime: string,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mime },
        body: blob,
      });
      if (res.ok) return;
    } catch {
      // fall through to retry
    }
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  throw new Error("Upload failed after retries");
}
