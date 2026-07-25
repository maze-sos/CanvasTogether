import { useEffect, useRef, useState } from "react";
import { getUser } from "../lib/session";
import { useStore } from "../store";
import type { PeerState } from "../yjs/hooks";
import type { CanvasObj } from "../yjs/objects";
import type { RoomConnection } from "../yjs/room";
import { exportJSON, exportPNG, exportSVG } from "../export/exporters";
import {
  IconClock,
  IconExport,
  IconImage,
  IconRedo,
  IconShare,
  IconText,
  IconUndo,
} from "./icons";

interface Props {
  roomName: string;
  peers: PeerState[];
  conn: RoomConnection;
  objects: CanvasObj[];
}

function StatusPill() {
  const { conn, synced } = useStore();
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
  return <span className={`status-pill ${cls}`}>{label}</span>;
}

export function TopBar({ roomName, peers, conn, objects }: Props) {
  const { followClientId, setFollow, setReplayOpen, showToast } = useStore();
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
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

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("Room link copied — share it to invite people");
    } catch {
      showToast(window.location.href);
    }
  };

  const runExport = async (kind: "png" | "svg" | "json") => {
    setExportOpen(false);
    try {
      if (kind === "json") exportJSON(objects, roomName);
      else if (kind === "svg") await exportSVG(objects, roomName);
      else await exportPNG(objects, roomName);
      showToast(`${kind.toUpperCase()} exported`);
    } catch (err) {
      showToast(`Export failed: ${(err as Error).message}`);
    }
  };

  return (
    <div className="topbar">
      <div className="topbar-left">
        <a className="brand" href="/" aria-label="Home">
          🎨
        </a>
        <span className="room-name">{roomName}</span>
        <StatusPill />
      </div>
      <div className="topbar-right">
        <div className="avatars">
          {me && (
            <span
              className="avatar me"
              style={{ background: me.color }}
              title={`${me.username} (you)`}
            >
              {me.username.slice(0, 2).toUpperCase()}
            </span>
          )}
          {peers
            .filter((p) => p.user)
            .map((p) => (
              <button
                key={p.clientId}
                className={`avatar ${followClientId === p.clientId ? "following" : ""}`}
                style={{ background: p.user!.color }}
                title={
                  followClientId === p.clientId
                    ? `Stop following ${p.user!.name}`
                    : `Follow ${p.user!.name}`
                }
                onClick={() =>
                  setFollow(followClientId === p.clientId ? null : p.clientId)
                }
              >
                {p.user!.name.slice(0, 2).toUpperCase()}
              </button>
            ))}
        </div>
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
        <button
          className="btn icon-only"
          onClick={() => setReplayOpen(true)}
          data-tip-down=""
          data-tip="Replay this session"
          aria-label="Replay this session"
        >
          <IconClock size={17} />
        </button>
        <div className="export-wrap" ref={exportRef}>
          <button
            className="btn"
            onClick={() => setExportOpen((o) => !o)}
            aria-expanded={exportOpen}
          >
            <IconExport size={16} /> Export
          </button>
          {exportOpen && (
            <div className="export-menu" role="menu">
              <button onClick={() => void runExport("png")}>
                <IconImage size={15} /> Image <span className="ext">PNG</span>
              </button>
              <button onClick={() => void runExport("svg")}>
                <IconText size={15} /> Vector <span className="ext">SVG</span>
              </button>
              <button onClick={() => void runExport("json")}>
                <IconExport size={15} /> Data <span className="ext">JSON</span>
              </button>
            </div>
          )}
        </div>
        <button className="btn primary" onClick={() => void share()}>
          <IconShare size={16} /> Share
        </button>
      </div>
    </div>
  );
}
