import type {
  AuthUser,
  FileSummary,
  HistoryResponse,
  PresignRequest,
  PresignResponse,
  ProjectDetail,
  ProjectSummary,
  RoomResponse,
  ShareLinkSummary,
  SharePermission,
} from "@rcic/shared";
import { getFreshAccessToken, refreshSession, setStoredUser } from "./session";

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
    const error = new Error(
      msg ?? `Request failed (${res.status})`,
    ) as Error & {
      status?: number;
    };
    error.status = res.status;
    throw error;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function query(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v);
  if (!entries.length) return "";
  return `?${entries.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&")}`;
}

export const api = {
  createRoom: (name: string, idempotencyKey: string) =>
    request<RoomResponse>("/rooms", {
      method: "POST",
      body: JSON.stringify({ name }),
      headers: { "Idempotency-Key": idempotencyKey },
    }),

  getRoom: (slug: string, shareToken?: string) =>
    request<RoomResponse>(`/rooms/${slug}${query({ share: shareToken })}`),

  history: (slug: string, cursor?: string, shareToken?: string) =>
    request<HistoryResponse>(
      `/rooms/${slug}/history${query({ cursor, share: shareToken })}`,
    ),

  // --- account ------------------------------------------------------------
  me: () => request<AuthUser>("/auth/me"),

  updateProfile: async (patch: { username?: string; color?: string }) => {
    const user = await request<AuthUser>("/auth/me", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    setStoredUser(user); // keep the cached identity in step with the server
    return user;
  },

  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>("/auth/me/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  // --- projects -----------------------------------------------------------
  projects: () => request<ProjectSummary[]>("/projects"),

  createProject: (name: string) =>
    request<ProjectSummary>("/projects", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  project: (id: string) => request<ProjectDetail>(`/projects/${id}`),

  renameProject: (id: string, name: string) =>
    request<{ id: string; name: string }>(`/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  deleteProject: (id: string) =>
    request<void>(`/projects/${id}`, { method: "DELETE" }),

  createFile: (projectId: string, name: string) =>
    request<RoomResponse>(`/projects/${projectId}/files`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  addMember: (projectId: string, email: string, role: "editor" | "viewer") =>
    request<{ userId: string }>(`/projects/${projectId}/members`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    }),

  updateMember: (
    projectId: string,
    userId: string,
    role: "editor" | "viewer",
  ) =>
    request<{ userId: string; role: string }>(
      `/projects/${projectId}/members/${userId}`,
      { method: "PATCH", body: JSON.stringify({ role }) },
    ),

  removeMember: (projectId: string, userId: string) =>
    request<void>(`/projects/${projectId}/members/${userId}`, {
      method: "DELETE",
    }),

  // --- files --------------------------------------------------------------
  legacyFiles: () => request<FileSummary[]>("/files/legacy"),

  renameFile: (fileId: string, name: string) =>
    request<{ id: string; slug: string; name: string }>(`/files/${fileId}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  deleteFile: (fileId: string) =>
    request<void>(`/files/${fileId}`, { method: "DELETE" }),

  adoptFile: (fileId: string, projectId: string) =>
    request<RoomResponse>(`/files/${fileId}/adopt`, {
      method: "POST",
      body: JSON.stringify({ projectId }),
    }),

  shareLinks: (fileId: string) =>
    request<ShareLinkSummary[]>(`/files/${fileId}/share-links`),

  createShareLink: (fileId: string, permission: SharePermission) =>
    request<ShareLinkSummary>(`/files/${fileId}/share-links`, {
      method: "POST",
      body: JSON.stringify({ permission }),
    }),

  revokeShareLink: (linkId: string) =>
    request<void>(`/files/share-links/${linkId}`, { method: "DELETE" }),

  presign: (req: PresignRequest & { shareToken?: string }) =>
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
