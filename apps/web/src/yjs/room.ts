import { HocuspocusProvider } from "@hocuspocus/provider";
import type { AwarenessState } from "@rcic/shared";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { getFreshAccessToken, getUser } from "../lib/session";

/** Origin token for all local transactions — scopes the UndoManager to MY edits. */
export const localOrigin = { local: true };

export interface RoomConnection {
  doc: Y.Doc;
  objects: Y.Map<Y.Map<unknown>>;
  /** Comment threads — a top-level map alongside `objects`, same persistence
   * for free (the sync server snapshots/logs the whole doc, not per-map). */
  comments: Y.Map<Y.Map<unknown>>;
  provider: HocuspocusProvider;
  persistence: IndexeddbPersistence;
  undo: Y.UndoManager;
  destroy: () => void;
}

export function connectRoom(
  slug: string,
  callbacks: {
    onStatus: (status: "connecting" | "connected" | "offline") => void;
    onSynced: () => void;
    /** Capability token from ?share=, for people who aren't project members. */
    shareToken?: string;
  },
): RoomConnection {
  const doc = new Y.Doc();
  const objects = doc.getMap<Y.Map<unknown>>("objects");
  const comments = doc.getMap<Y.Map<unknown>>("comments");

  // Offline-first: local persistence loads instantly; server diff merges on connect.
  const persistence = new IndexeddbPersistence(`rcic-${slug}`, doc);
  persistence.on("synced", callbacks.onSynced);

  const provider = new HocuspocusProvider({
    url: import.meta.env.VITE_SYNC_URL as string,
    name: slug,
    document: doc,
    // Async token: every (re)connect gets a currently-valid JWT, so long
    // sessions and offline→online transitions never die on an expired token.
    // JSON so a share token can ride along; the server also accepts a bare JWT,
    // which keeps web and sync deployable independently.
    token: async () => {
      const jwt = (await getFreshAccessToken()) ?? "";
      return callbacks.shareToken
        ? JSON.stringify({ jwt, share: callbacks.shareToken })
        : jwt;
    },
    onStatus: ({ status }) => {
      callbacks.onStatus(status === "connected" ? "connected" : "offline");
    },
    onAuthenticationFailed: () => {
      callbacks.onStatus("offline");
    },
  });

  const user = getUser();
  if (user) {
    const state: AwarenessState = {
      user: { id: user.id, name: user.username, color: user.color },
    };
    provider.setAwarenessField("user", state.user);
  }

  const undo = new Y.UndoManager(objects, {
    trackedOrigins: new Set([localOrigin]),
    captureTimeout: 400,
  });

  return {
    doc,
    objects,
    comments,
    provider,
    persistence,
    undo,
    destroy: () => {
      undo.destroy();
      provider.destroy();
      void persistence.destroy();
      doc.destroy();
    },
  };
}
