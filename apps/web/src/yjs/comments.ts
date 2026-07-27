import { useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { localOrigin } from "./room";
import { newId } from "./objects";

/** Soft client-side cap — comments have no server-side abuse backstop like
 * `objects` does, so this is what stands between an accident and a huge doc. */
const MAX_COMMENTS_PER_ROOM = 1000;

export interface Comment {
  id: string;
  x: number;
  y: number;
  /** Canvas object this is pinned to, or "" for a free-floating comment. */
  objectId: string;
  /** "" for a root (thread-starting) comment; otherwise the root's id. */
  parentId: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  text: string;
  /** userIds tagged with @ in this comment. */
  mentions: string[];
  createdAt: number;
  resolved: boolean;
}

function tx(doc: Y.Doc, fn: () => void) {
  doc.transact(fn, localOrigin);
}

function readComment(id: string, m: Y.Map<unknown>): Comment {
  return {
    id,
    x: (m.get("x") as number) ?? 0,
    y: (m.get("y") as number) ?? 0,
    objectId: (m.get("objectId") as string) ?? "",
    parentId: (m.get("parentId") as string) ?? "",
    authorId: (m.get("authorId") as string) ?? "",
    authorName: (m.get("authorName") as string) ?? "",
    authorColor: (m.get("authorColor") as string) ?? "#6d8dfa",
    text: (m.get("text") as string) ?? "",
    mentions: (m.get("mentions") as string[]) ?? [],
    createdAt: (m.get("createdAt") as number) ?? 0,
    resolved: (m.get("resolved") as boolean) ?? false,
  };
}

export function readAllComments(comments: Y.Map<Y.Map<unknown>>): Comment[] {
  const out: Comment[] = [];
  comments.forEach((m, id) => out.push(readComment(id, m)));
  out.sort((a, b) => a.createdAt - b.createdAt);
  return out;
}

export function createComment(
  doc: Y.Doc,
  comments: Y.Map<Y.Map<unknown>>,
  init: Omit<Comment, "id" | "createdAt" | "resolved">,
): string | null {
  if (comments.size >= MAX_COMMENTS_PER_ROOM) return null;
  const id = newId();
  tx(doc, () => {
    const m = new Y.Map<unknown>();
    const full: Omit<Comment, "id"> = {
      ...init,
      createdAt: Date.now(),
      resolved: false,
    };
    for (const [k, v] of Object.entries(full)) m.set(k, v);
    comments.set(id, m);
  });
  return id;
}

export function updateComment(
  doc: Y.Doc,
  comments: Y.Map<Y.Map<unknown>>,
  id: string,
  patch: Partial<Omit<Comment, "id">>,
) {
  const m = comments.get(id);
  if (!m) return;
  tx(doc, () => {
    for (const [k, v] of Object.entries(patch)) m.set(k, v);
  });
}

export function deleteComment(
  doc: Y.Doc,
  comments: Y.Map<Y.Map<unknown>>,
  id: string,
) {
  tx(doc, () => {
    // A root comment takes its replies with it — an orphaned reply thread
    // pointing at nothing would just be confusing dead weight.
    comments.forEach((m, cid) => {
      if (cid === id || m.get("parentId") === id) comments.delete(cid);
    });
  });
}

/** Root comments (threads) and their replies, both sorted oldest-first. */
export function threadsOf(all: Comment[]): {
  roots: Comment[];
  repliesOf: Map<string, Comment[]>;
} {
  const roots: Comment[] = [];
  const repliesOf = new Map<string, Comment[]>();
  for (const c of all) {
    if (!c.parentId) {
      roots.push(c);
    } else {
      const list = repliesOf.get(c.parentId) ?? [];
      list.push(c);
      repliesOf.set(c.parentId, list);
    }
  }
  return { roots, repliesOf };
}

/** All comments in the room, live — same observeDeep + rAF-batched re-read
 * pattern `useObjects` uses for the objects map. */
export function useComments(comments: Y.Map<Y.Map<unknown>> | null): Comment[] {
  const [version, setVersion] = useState(0);
  const frame = useRef(0);

  useEffect(() => {
    if (!comments) return;
    const onChange = () => {
      if (frame.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        setVersion((v) => v + 1);
      });
    };
    comments.observeDeep(onChange);
    onChange();
    return () => {
      comments.unobserveDeep(onChange);
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [comments]);

  return useMemo(
    () => (comments ? readAllComments(comments) : []),
    [comments, version],
  );
}
