import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { getUser, hasSession } from "../lib/session";
import { UsernameModal } from "../components/UsernameModal";

interface RecentRoom {
  slug: string;
  name: string;
  ts: number;
}

export function readRecentRooms(): RecentRoom[] {
  try {
    return (
      JSON.parse(localStorage.getItem("rcic.recent") ?? "[]") as RecentRoom[]
    ).slice(0, 8);
  } catch {
    return [];
  }
}

export function rememberRoom(slug: string, name: string) {
  const rest = readRecentRooms().filter((r) => r.slug !== slug);
  localStorage.setItem(
    "rcic.recent",
    JSON.stringify([{ slug, name, ts: Date.now() }, ...rest].slice(0, 8)),
  );
}

export function Landing() {
  const navigate = useNavigate();
  const [roomName, setRoomName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needName, setNeedName] = useState(false);
  const [user, setUser] = useState(getUser());
  const recent = readRecentRooms();

  useEffect(() => {
    void hasSession().then((ok) => {
      if (!ok) setUser(null);
    });
  }, []);

  const create = async () => {
    if (busy) return;
    if (!user) {
      setNeedName(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const room = await api.createRoom(
        roomName.trim() || "Untitled canvas",
        crypto.randomUUID(),
      );
      rememberRoom(room.slug, room.name);
      navigate(`/f/${room.slug}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <div className="landing-card">
        <span className="landing-logo">🎨</span>
        <h1>
          Think together on an <span className="grad">infinite canvas</span>
        </h1>
        <p className="tagline">
          Create a room, share the link. Sticky notes, shapes, images and voice
          notes sync live — with physics, so you can throw things at your
          teammates' ideas.
        </p>
        <div className="landing-form">
          <input
            placeholder="Name your canvas (e.g. Sprint retro)"
            value={roomName}
            maxLength={60}
            onChange={(e) => setRoomName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
          />
          <button
            className="btn primary big"
            disabled={busy}
            onClick={() => void create()}
          >
            {busy ? "Creating…" : "Create a room"}
          </button>
        </div>
        {user && (
          <p className="muted">
            You'll join as <b>{user.username}</b>
          </p>
        )}
        {error && <p className="error">{error}</p>}
        {recent.length > 0 && (
          <div className="recent">
            <h3>Recent rooms</h3>
            {recent.map((r) => (
              <button
                key={r.slug}
                className="recent-row"
                onClick={() => navigate(`/f/${r.slug}`)}
              >
                <span>{r.name}</span>
                <span className="muted">
                  {new Date(r.ts).toLocaleDateString()}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="feature-chips">
          <span className="chip">⚡ Real-time sync</span>
          <span className="chip">🧲 Physics engine</span>
          <span className="chip">📡 Offline-first</span>
          <span className="chip">⏱ Session replay</span>
          <span className="chip">🗺 Minimap radar</span>
          <span className="chip">🎙 Voice notes</span>
        </div>
        <p className="footnote">
          Free · no account needed · exports to PNG, SVG and JSON
        </p>
      </div>
      {needName && (
        <UsernameModal
          title="First, pick a name"
          onDone={() => {
            setUser(getUser());
            setNeedName(false);
          }}
        />
      )}
    </div>
  );
}
