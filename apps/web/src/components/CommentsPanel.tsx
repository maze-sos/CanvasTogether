import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectMemberSummary, RoomResponse } from "@rcic/shared";
import { api } from "../lib/api";
import { getUser } from "../lib/session";
import { useStore } from "../store";
import {
  createComment,
  threadsOf,
  updateComment,
  type Comment,
} from "../yjs/comments";
import type { PeerState } from "../yjs/hooks";
import type { RoomConnection } from "../yjs/room";
import { IconAt, IconClose, IconComment } from "./icons";

interface Props {
  conn: RoomConnection;
  comments: Comment[];
  room: RoomResponse;
  peers: PeerState[];
  mayEdit: boolean;
}

interface Person {
  id: string;
  name: string;
}

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function CommentBubble({ c }: { c: Comment }) {
  return (
    <div className="comment-bubble">
      <span
        className="comment-avatar"
        style={{ background: c.authorColor }}
        aria-hidden
      >
        {c.authorName.slice(0, 2).toUpperCase()}
      </span>
      <div className="comment-bubble-body">
        <div className="comment-bubble-head">
          <span className="comment-bubble-name">{c.authorName}</span>
          <span className="comment-bubble-time">{timeAgo(c.createdAt)}</span>
        </div>
        <p className="comment-bubble-text">{c.text}</p>
      </div>
    </div>
  );
}

function Composer({
  placeholder,
  candidates,
  disabled,
  onSubmit,
  onCancel,
}: {
  placeholder: string;
  candidates: Person[];
  disabled: boolean;
  onSubmit: (text: string, mentions: string[]) => void;
  onCancel?: () => void;
}) {
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSubmit(trimmed, mentions);
    setText("");
    setMentions([]);
  };

  return (
    <div className="comment-composer">
      <textarea
        className="comment-textarea"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        rows={2}
        maxLength={1000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          if (e.key === "Escape") onCancel?.();
        }}
      />
      <div className="comment-composer-row">
        <div className="comment-mention-wrap">
          <button
            type="button"
            className="btn icon-only"
            disabled={disabled || candidates.length === 0}
            title="Tag someone"
            aria-label="Tag someone"
            onClick={() => setPickerOpen((o) => !o)}
          >
            <IconAt size={14} />
          </button>
          {pickerOpen && (
            <div className="mention-picker" role="menu">
              {candidates.map((p) => (
                <button
                  key={p.id}
                  role="menuitem"
                  onClick={() => {
                    setText((t) =>
                      t && !t.endsWith(" ")
                        ? `${t} @${p.name} `
                        : `${t}@${p.name} `,
                    );
                    setMentions((m) => [...new Set([...m, p.id])]);
                    setPickerOpen(false);
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
        {onCancel && (
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          className="btn primary"
          disabled={disabled || !text.trim()}
          onClick={submit}
        >
          Post
        </button>
      </div>
    </div>
  );
}

export function CommentsPanel({ conn, comments, room, peers, mayEdit }: Props) {
  const open = useStore((s) => s.commentsPanelOpen);
  const setOpen = useStore((s) => s.setCommentsPanelOpen);
  const openId = useStore((s) => s.openCommentId);
  const setOpenId = useStore((s) => s.setOpenCommentId);
  const pendingAt = useStore((s) => s.pendingCommentAt);
  const setPendingAt = useStore((s) => s.setPendingCommentAt);
  const setViewport = useStore((s) => s.setViewport);
  const showToast = useStore((s) => s.showToast);
  const me = getUser();
  const [members, setMembers] = useState<ProjectMemberSummary[]>([]);

  useEffect(() => {
    if (!open || !room.projectId) return;
    let cancelled = false;
    api
      .project(room.projectId)
      .then((p) => {
        if (!cancelled) setMembers(p.members);
      })
      .catch(() => {
        // Non-fatal — tagging just falls back to whoever's currently connected.
      });
    return () => {
      cancelled = true;
    };
  }, [open, room.projectId]);

  const candidates = useMemo<Person[]>(() => {
    const map = new Map<string, Person>();
    for (const p of peers) {
      if (p.user && p.user.id !== me?.id) {
        map.set(p.user.id, { id: p.user.id, name: p.user.name });
      }
    }
    for (const m of members) {
      if (m.userId !== me?.id)
        map.set(m.userId, { id: m.userId, name: m.username });
    }
    return [...map.values()];
  }, [peers, members, me?.id]);

  const { roots, repliesOf } = useMemo(() => threadsOf(comments), [comments]);

  // Notify me when a newly-arrived comment mentions me. The first render just
  // establishes the baseline — nobody needs to be told about the room's
  // entire comment history the moment they open it.
  const seenIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(comments.map((c) => c.id));
    if (seenIds.current === null) {
      seenIds.current = ids;
      return;
    }
    if (me) {
      for (const c of comments) {
        if (
          !seenIds.current.has(c.id) &&
          c.authorId !== me.id &&
          c.mentions.includes(me.id)
        ) {
          showToast(`${c.authorName} mentioned you in a comment`);
        }
      }
    }
    seenIds.current = ids;
  }, [comments, me, showToast]);

  const locate = (c: Comment) => {
    const v = useStore.getState().viewport;
    setViewport({
      x: window.innerWidth / 2 - c.x * v.scale,
      y: window.innerHeight / 2 - c.y * v.scale,
      scale: v.scale,
    });
  };

  const postRoot = (text: string, mentions: string[]) => {
    if (!pendingAt || !me) return;
    const id = createComment(conn.doc, conn.comments, {
      x: pendingAt.x,
      y: pendingAt.y,
      objectId: "",
      parentId: "",
      authorId: me.id,
      authorName: me.username,
      authorColor: me.color,
      text,
      mentions,
    });
    setPendingAt(null);
    if (id) setOpenId(id);
  };

  const postReply =
    (parentId: string) => (text: string, mentions: string[]) => {
      if (!me) return;
      const root = comments.find((c) => c.id === parentId);
      createComment(conn.doc, conn.comments, {
        x: root?.x ?? 0,
        y: root?.y ?? 0,
        objectId: "",
        parentId,
        authorId: me.id,
        authorName: me.username,
        authorColor: me.color,
        text,
        mentions,
      });
    };

  const unresolvedCount = roots.filter((r) => !r.resolved).length;

  if (!open) {
    return (
      <button
        className="comments-fab"
        onClick={() => setOpen(true)}
        aria-label="Open comments"
        data-tip-down=""
        data-tip="Comments"
      >
        <IconComment size={20} />
        {unresolvedCount > 0 && (
          <span className="comments-fab-badge">{unresolvedCount}</span>
        )}
      </button>
    );
  }

  const openThread = openId ? roots.find((r) => r.id === openId) : undefined;

  return (
    <div className="comments-panel">
      <div className="comments-panel-head">
        <span>Comments</span>
        <button
          className="btn icon-only"
          aria-label="Close comments"
          onClick={() => setOpen(false)}
        >
          <IconClose size={14} />
        </button>
      </div>

      {pendingAt && mayEdit && !openThread && (
        <div className="comment-new">
          <div className="sp-label">New comment</div>
          <Composer
            placeholder="What's this about?"
            candidates={candidates}
            disabled={!mayEdit}
            onSubmit={postRoot}
            onCancel={() => setPendingAt(null)}
          />
        </div>
      )}

      {openThread ? (
        <div className="comment-thread">
          <button
            className="btn ghost comment-back"
            onClick={() => setOpenId(null)}
          >
            ← All comments
          </button>
          <div className="comment-thread-scroll">
            <CommentBubble c={openThread} />
            {(repliesOf.get(openThread.id) ?? []).map((r) => (
              <CommentBubble key={r.id} c={r} />
            ))}
          </div>
          {mayEdit && (
            <>
              <Composer
                placeholder="Reply…"
                candidates={candidates}
                disabled={!mayEdit}
                onSubmit={postReply(openThread.id)}
              />
              <button
                className="btn ghost"
                onClick={() =>
                  updateComment(conn.doc, conn.comments, openThread.id, {
                    resolved: !openThread.resolved,
                  })
                }
              >
                {openThread.resolved ? "Reopen thread" : "Resolve thread"}
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="comment-list">
          {roots.length === 0 && !pendingAt && (
            <p className="hint">
              No comments yet — pick the comment tool and click anywhere on the
              canvas to pin one.
            </p>
          )}
          {roots.map((r) => (
            <button
              key={r.id}
              className={`comment-list-item ${r.resolved ? "resolved" : ""}`}
              onClick={() => {
                setOpenId(r.id);
                locate(r);
              }}
            >
              <span
                className="comment-avatar"
                style={{ background: r.authorColor }}
                aria-hidden
              >
                {r.authorName.slice(0, 2).toUpperCase()}
              </span>
              <span className="comment-list-body">
                <span className="comment-list-name">{r.authorName}</span>
                <span className="comment-list-text">{r.text}</span>
              </span>
              {(repliesOf.get(r.id)?.length ?? 0) > 0 && (
                <span className="comment-list-replies">
                  {repliesOf.get(r.id)!.length}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
