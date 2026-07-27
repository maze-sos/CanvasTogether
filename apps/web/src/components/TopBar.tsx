import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { RoomResponse } from "@rcic/shared";
import { getUser } from "../lib/session";
import { useStore } from "../store";
import type { PeerState } from "../yjs/hooks";
import type { CanvasObj } from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";
import { exportJSON, exportPNG, exportSVG } from "../export/exporters";
import { BrandMark } from "./BrandMark";
import { ThemeToggle } from "./ThemeToggle";
import {
  IconClock,
  IconExport,
  IconEye,
  IconFit,
  IconImage,
  IconRedo,
  IconShare,
  IconText,
  IconUndo,
} from "./icons";

interface Props {
  room: RoomResponse;
  peers: PeerState[];
  conn: RoomConnection;
  objects: CanvasObj[];
  mayEdit: boolean;
}

function StatusPill() {
  const conn = useStore((s) => s.conn);
  const synced = useStore((s) => s.synced);
  const label =
    conn === "connected"
      ? "Live"
      : conn === "connecting"
        ? "Connecting…"
        : synced
          ? "Offline — saved locally"
          : "Offline";
  const cls =
    conn === "connected" ? "ok" : conn === "connecting" ? "wait" : "off";
  return (
    <span className={`status-pill ${cls}`} title={label}>
      <span className="status-dot-icon" />
      <span className="status-label-text">{label}</span>
    </span>
  );
}

export function TopBar({ room, peers, conn, objects, mayEdit }: Props) {
  const followClientId = useStore((s) => s.followClientId);
  const setFollow = useStore((s) => s.setFollow);
  const setViewport = useStore((s) => s.setViewport);
  const setReplayOpen = useStore((s) => s.setReplayOpen);
  const showToast = useStore((s) => s.showToast);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const avatarsRef = useRef<HTMLDivElement>(null);
  const me = getUser();

  // Close the export menu on any outside click.
  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!exportRef.current?.contains(e.target as Node)) setExportOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [exportOpen]);

  // Close the peer menu on any outside click.
  useEffect(() => {
    if (menuFor === null) return;
    const onDown = (e: PointerEvent) => {
      if (!avatarsRef.current?.contains(e.target as Node)) setMenuFor(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [menuFor]);

  // One-time jump to where a peer currently is — unlike Follow, it doesn't
  // keep tracking them afterward, so it can't fight an existing follow.
  const locate = (peer: PeerState) => {
    if (!peer.viewport) {
      showToast(
        `${peer.user?.name ?? "That person"} hasn't shared their view yet`,
      );
      setMenuFor(null);
      return;
    }
    setFollow(null);
    const cx = peer.viewport.x + peer.viewport.w / 2;
    const cy = peer.viewport.y + peer.viewport.h / 2;
    const scale = useStore.getState().viewport.scale;
    setViewport({
      x: window.innerWidth / 2 - cx * scale,
      y: window.innerHeight / 2 - cy * scale,
      scale,
    });
    setMenuFor(null);
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("Canvas link copied — share it to invite people", "success");
    } catch {
      showToast(window.location.href);
    }
  };

  const runExport = async (kind: "png" | "svg" | "json") => {
    setExportOpen(false);
    try {
      if (kind === "json") exportJSON(objects, room.name);
      else if (kind === "svg") await exportSVG(objects, room.name);
      else await exportPNG(objects, room.name);
      showToast(`${kind.toUpperCase()} exported`, "success");
    } catch (err) {
      showToast(`Export failed: ${(err as Error).message}`, "error");
    }
  };

  return (
    <div className="topbar">
      <div className="topbar-left">
        <Link className="brand" to="/" aria-label="CanvasTogether home">
          <BrandMark variant="icon" size={26} />
        </Link>
        {room.projectId && room.projectName && (
          <Link className="topbar-project" to={`/p/${room.projectId}`}>
            {room.projectName}
            <span aria-hidden> / </span>
          </Link>
        )}
        <span className="room-name">{room.name}</span>
        <StatusPill />
        {!mayEdit && (
          <span className="status-pill view" title="You have view-only access">
            <IconEye size={13} /> View only
          </span>
        )}
      </div>
      <div className="topbar-right">
        <div className="avatars" ref={avatarsRef}>
          {me && (
            <span
              className="avatar me"
              style={{ background: me.color }}
              data-tip-down=""
              data-tip={`${me.username} (you)`}
            >
              {me.username.slice(0, 2).toUpperCase()}
            </span>
          )}
          {peers
            .filter((p) => p.user)
            .map((p) => {
              const following = followClientId === p.clientId;
              const open = menuFor === p.clientId;
              return (
                <div className="avatar-wrap" key={p.clientId}>
                  <button
                    className={`avatar ${following ? "following" : ""}`}
                    style={{ background: p.user!.color }}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    data-tip-down={open ? undefined : ""}
                    data-tip={
                      open
                        ? undefined
                        : following
                          ? `Following ${p.user!.name}`
                          : p.user!.name
                    }
                    onClick={() => setMenuFor(open ? null : p.clientId)}
                  >
                    {p.user!.name.slice(0, 2).toUpperCase()}
                  </button>
                  {open && (
                    <div className="avatar-menu" role="menu">
                      <div className="avatar-menu-name">{p.user!.name}</div>
                      <button role="menuitem" onClick={() => locate(p)}>
                        <IconFit size={15} /> Locate
                      </button>
                      <button
                        role="menuitem"
                        onClick={() => {
                          setFollow(following ? null : p.clientId);
                          setMenuFor(null);
                        }}
                      >
                        <IconEye size={15} />
                        {following ? "Stop following" : "Follow"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
        </div>
        {mayEdit && (
          <>
            <button
              className="btn icon-only"
              onClick={() => conn.undo.undo()}
              data-tip-down=""
              data-tip="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <IconUndo size={17} />
            </button>
            <button
              className="btn icon-only"
              onClick={() => conn.undo.redo()}
              data-tip-down=""
              data-tip="Redo (Ctrl+Y)"
              aria-label="Redo"
            >
              <IconRedo size={17} />
            </button>
          </>
        )}
        <button
          className="btn icon-only"
          onClick={() => setReplayOpen(true)}
          data-tip-down=""
          data-tip="Replay this session"
          aria-label="Replay this session"
        >
          <IconClock size={17} />
        </button>
        <ThemeToggle compact />
        <div className="export-wrap" ref={exportRef}>
          <button
            className="btn"
            onClick={() => setExportOpen((o) => !o)}
            aria-expanded={exportOpen}
            aria-haspopup="menu"
            title="Export canvas"
          >
            <IconExport size={16} /> <span className="btn-label-text">Export</span>
          </button>
          {exportOpen && (
            <div className="export-menu" role="menu">
              <button role="menuitem" onClick={() => void runExport("png")}>
                <IconImage size={15} /> Image <span className="ext">PNG</span>
              </button>
              <button role="menuitem" onClick={() => void runExport("svg")}>
                <IconText size={15} /> Vector <span className="ext">SVG</span>
              </button>
              <button role="menuitem" onClick={() => void runExport("json")}>
                <IconExport size={15} /> Data <span className="ext">JSON</span>
              </button>
            </div>
          )}
        </div>
        <button className="btn primary" onClick={() => void share()} title="Share canvas link">
          <IconShare size={16} /> <span className="btn-label-text">Share</span>
        </button>
      </div>
    </div>
  );
}
