import { z } from "zod";

// ---------------------------------------------------------------------------
// Limits (enforced server-side; mirrored client-side for UX)
// ---------------------------------------------------------------------------
export const LIMITS = {
  MAX_OBJECTS_PER_ROOM: 1000,
  MAX_CONNECTIONS_PER_ROOM: 25,
  MAX_IMAGE_BYTES: 8 * 1024 * 1024,
  MAX_AUDIO_BYTES: 15 * 1024 * 1024,
  MAX_IMAGE_DIMENSION: 2048, // client downscales before upload
  // 500 base64-encoded Yjs updates per page is a multi-MB response; the replay
  // UI pages anyway, so a smaller page keeps each request cheap.
  HISTORY_PAGE_SIZE: 100,
} as const;

export const ALLOWED_IMAGE_MIME = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export const ALLOWED_AUDIO_MIME = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
] as const;

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export const usernameSchema = z
  .string()
  .trim()
  .min(2)
  .max(24)
  .regex(
    /^[\p{L}\p{N} _.-]+$/u,
    "Only letters, numbers, spaces, _ . - allowed",
  );

export const USER_COLORS = [
  "#e11d48",
  "#f97316",
  "#f59e0b",
  "#84cc16",
  "#10b981",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#d946ef",
  "#ec4899",
] as const;

export const emailSchema = z.string().trim().toLowerCase().email().max(200);

// Long enough to matter, short enough that bcrypt sees the whole thing (bcrypt
// silently truncates at 72 bytes, so refusing longer input is more honest than
// accepting a password whose tail is ignored).
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use at most 72 characters");

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthUser {
  id: string;
  username: string;
  color: string;
  email?: string | null;
  isGuest?: boolean;
}

export interface AuthResponse extends AuthTokens {
  user: AuthUser;
}

// ---------------------------------------------------------------------------
// Projects, files and access control
// ---------------------------------------------------------------------------

/** Ordered weakest → strongest; `roleAtLeast` relies on the order. */
export const PROJECT_ROLES = ["viewer", "editor", "owner"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export type SharePermission = "view" | "edit";

/** What the caller may do with a file: a role, a link grant, or nothing. */
export type AccessLevel = ProjectRole | "none";

export function roleAtLeast(role: ProjectRole, minimum: ProjectRole): boolean {
  return PROJECT_ROLES.indexOf(role) >= PROJECT_ROLES.indexOf(minimum);
}

export function canEdit(access: AccessLevel): boolean {
  return access !== "none" && roleAtLeast(access, "editor");
}

export const projectNameSchema = z.string().trim().min(1).max(60);
export const fileNameSchema = z.string().trim().min(1).max(60);

export interface ProjectSummary {
  id: string;
  name: string;
  role: ProjectRole;
  fileCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberSummary {
  userId: string;
  username: string;
  email: string | null;
  color: string;
  role: ProjectRole;
}

export interface FileSummary {
  id: string;
  slug: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  members: ProjectMemberSummary[];
  files: FileSummary[];
}

export interface ShareLinkSummary {
  id: string;
  token: string;
  permission: SharePermission;
  createdAt: string;
  revokedAt: string | null;
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------
export const roomNameSchema = z.string().trim().min(1).max(60);

export interface RoomResponse {
  id: string;
  slug: string;
  name: string;
  createdAt: string;
  projectId?: string | null;
  projectName?: string | null;
  /** What the caller may do here, resolved from membership or a share link. */
  access?: AccessLevel;
}

export interface HistoryEntry {
  id: string; // BigInt serialized
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
  update: string; // base64 Yjs update
}

export interface HistoryResponse {
  entries: HistoryEntry[];
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------
// Canvas objects (stored per-object as a Y.Map matching this shape;
// `text` lives as a nested Y.Text under key "text")
// ---------------------------------------------------------------------------
export type ObjectType = "shape" | "text" | "sticky" | "image" | "audio";
export type ShapeKind = "rect" | "ellipse" | "triangle";

export interface BaseObject {
  id: string;
  type: ObjectType;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  z: number;
  fill: string;
  stroke: string;
  fontSize: number;
  shape: ShapeKind; // used by type=shape
  url: string; // used by image/audio
  physics: boolean;
  createdBy: string;
  // text content is a Y.Text — represented as plain string in snapshots/exports
  text?: string;
}

export const OBJECT_DEFAULTS: Omit<BaseObject, "id" | "type" | "createdBy"> = {
  x: 0,
  y: 0,
  w: 160,
  h: 100,
  rotation: 0,
  z: 0,
  fill: "#fde68a",
  stroke: "#111827",
  fontSize: 18,
  shape: "rect",
  url: "",
  physics: false,
};

// ---------------------------------------------------------------------------
// Awareness payload (ephemeral — never persisted or logged)
// ---------------------------------------------------------------------------
export interface AwarenessUser {
  id: string;
  name: string;
  color: string;
}

export interface ViewportBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhysicsDelta {
  x: number;
  y: number;
  r: number; // rotation (deg)
  vx: number;
  vy: number;
  ts: number;
}

export interface AwarenessState {
  user?: AwarenessUser;
  cursor?: { x: number; y: number } | null;
  viewport?: ViewportBounds;
  // objectId -> in-flight physics position, only while this client simulates it
  phys?: Record<string, PhysicsDelta>;
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------
export const presignRequestSchema = z.object({
  roomSlug: z.string().min(1),
  kind: z.enum(["image", "audio"]),
  mime: z.string().min(1),
  size: z.number().int().positive(),
});

export type PresignRequest = z.infer<typeof presignRequestSchema>;

export interface PresignResponse {
  uploadUrl: string;
  publicUrl: string;
  key: string;
}

export const uploadCompleteSchema = z.object({
  key: z.string().min(1).max(200),
});

export type UploadCompleteRequest = z.infer<typeof uploadCompleteSchema>;

export function validateUpload(req: PresignRequest): string | null {
  if (req.kind === "image") {
    if (!ALLOWED_IMAGE_MIME.includes(req.mime as never))
      return `Unsupported image type: ${req.mime}`;
    if (req.size > LIMITS.MAX_IMAGE_BYTES) return "Image too large (max 8 MB)";
  } else {
    if (!ALLOWED_AUDIO_MIME.includes(req.mime as never))
      return `Unsupported audio type: ${req.mime}`;
    if (req.size > LIMITS.MAX_AUDIO_BYTES) return "Audio too large (max 15 MB)";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Small utils shared by web + tests
// ---------------------------------------------------------------------------

/** Minimal prefix/suffix diff so textarea edits become granular Y.Text ops. */
export function textDiff(
  oldStr: string,
  newStr: string,
): { index: number; remove: number; insert: string } | null {
  if (oldStr === newStr) return null;
  let start = 0;
  const maxStart = Math.min(oldStr.length, newStr.length);
  while (start < maxStart && oldStr[start] === newStr[start]) start++;
  let endOld = oldStr.length;
  let endNew = newStr.length;
  while (
    endOld > start &&
    endNew > start &&
    oldStr[endOld - 1] === newStr[endNew - 1]
  ) {
    endOld--;
    endNew--;
  }
  return {
    index: start,
    remove: endOld - start,
    insert: newStr.slice(start, endNew),
  };
}
