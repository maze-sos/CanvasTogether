import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { UsernameModal } from "../components/UsernameModal";
import { SiteFooter } from "../components/site/SiteFooter";
import { SiteNav } from "../components/site/SiteNav";
import {
  IconAudioNote,
  IconChevronRight,
  IconClock,
  IconFile,
  IconForce,
  IconPan,
  IconPhysics,
  IconSticky,
  IconUsers,
} from "../components/icons";
import { api } from "../lib/api";
import { getUser, hasSession, isRegistered } from "../lib/session";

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

const FEATURES = [
  {
    Icon: IconUsers,
    title: "Everyone, live",
    body: "Cursors, selections and edits stream between people as they happen. Follow a teammate to ride along with their viewport.",
  },
  {
    Icon: IconPhysics,
    title: "Objects with weight",
    body: "Throw a sticky note. Watch it collide, settle and come to rest in the same place on every screen. Attract and repel to sort a mess quickly.",
  },
  {
    Icon: IconPan,
    title: "Genuinely infinite",
    body: "Pan and zoom across an unbounded surface that stays smooth past a thousand objects, with a minimap that shows where everyone is working.",
  },
  {
    Icon: IconAudioNote,
    title: "Voice notes on the canvas",
    body: "Record a thought where it belongs instead of typing a paragraph. It sits on the board as a playable card.",
  },
  {
    Icon: IconClock,
    title: "Rewind the session",
    body: "Every change is logged, so you can scrub the whole file back to any moment and watch how the thinking unfolded.",
  },
  {
    Icon: IconForce,
    title: "Works offline",
    body: "Lose the network and keep editing. Changes are held locally and merged without conflicts the moment you reconnect.",
  },
];

const STEPS = [
  {
    title: "Start a file",
    body: "Name it and you are on the canvas. No setup, no template picker.",
  },
  {
    title: "Share the link",
    body: "Send a view or edit link to anyone, or add teammates to the project by email.",
  },
  {
    title: "Think out loud",
    body: "Shapes, stickies, images and voice notes — arranged however the problem wants to be arranged.",
  },
];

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
    <div className="site">
      <SiteNav />

      <main>
        <section className="hero">
          <div className="hero-inner">
            <p className="eyebrow">Real-time collaborative canvas</p>
            <h1>
              Think together on an <span className="grad">infinite canvas</span>
            </h1>
            <p className="hero-lede">
              Sticky notes, shapes, images and voice notes on a surface that
              never runs out of room — with real physics, live cursors and a
              replay of everything that happened.
            </p>

            <form
              className="hero-form"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <label className="sr-only" htmlFor="canvas-name">
                Name your canvas
              </label>
              <input
                id="canvas-name"
                placeholder="Name your canvas (e.g. Sprint retro)"
                value={roomName}
                maxLength={60}
                onChange={(e) => setRoomName(e.target.value)}
              />
              <button className="btn primary big" type="submit" disabled={busy}>
                {busy ? "Creating…" : "Start a canvas"}
                <IconChevronRight size={16} />
              </button>
            </form>

            <p className="hero-note muted">
              {user ? (
                <>
                  You&apos;ll join as <b>{user.username}</b>
                  {!isRegistered() && (
                    <>
                      {" · "}
                      <Link to="/register">create an account</Link> to keep
                      projects
                    </>
                  )}
                </>
              ) : (
                <>Free to try · no account needed to open a canvas</>
              )}
            </p>

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="hero-visual" aria-hidden>
            <div className="hero-canvas">
              <span className="hero-note-card note-a">Problem framing</span>
              <span className="hero-note-card note-b">What if we…</span>
              <span className="hero-note-card note-c">Ship Thursday</span>
              <span className="hero-shape shape-a" />
              <span className="hero-shape shape-b" />
              <span className="hero-cursor cursor-a">
                <span>Ada</span>
              </span>
              <span className="hero-cursor cursor-b">
                <span>Ken</span>
              </span>
            </div>
          </div>
        </section>

        <section className="section recent-section">
          <h2 className="section-title">Explore demo & test canvases</h2>
          <p
            className="section-lede muted"
            style={{
              marginTop: "-0.5rem",
              marginBottom: "1.25rem",
              maxWidth: "700px",
            }}
          >
            These rooms are standalone public test canvases (created without a
            project workspace). Anyone with the link can edit. To create private
            design files and manage team permissions, please{" "}
            <Link to="/register" style={{ textDecoration: "underline" }}>
              create an account
            </Link>{" "}
            and start a project.
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: "10px",
              marginBottom: recent.length > 0 ? "1.5rem" : "0",
            }}
          >
            <Link to="/f/demo" className="file-row">
              <span style={{ fontSize: "1.2rem" }}>✨</span>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  minWidth: 0,
                  flex: 1,
                }}
              >
                <span className="file-row-name" style={{ fontWeight: 600 }}>
                  Shared Showcase Demo
                </span>
                <span
                  className="muted"
                  style={{ whiteSpace: "normal", fontSize: "12px" }}
                >
                  Interactive onboarding room with sticky notes & physics
                </span>
              </div>
            </Link>
            <Link to="/f/perf-150" className="file-row">
              <span style={{ fontSize: "1.2rem" }}>⚡</span>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  minWidth: 0,
                  flex: 1,
                }}
              >
                <span className="file-row-name" style={{ fontWeight: 600 }}>
                  150-Object Benchmark
                </span>
                <span
                  className="muted"
                  style={{ whiteSpace: "normal", fontSize: "12px" }}
                >
                  Test 60fps pan & zoom rendering and viewport culling
                </span>
              </div>
            </Link>
          </div>

          {recent.length > 0 && (
            <div>
              <h3
                style={{
                  fontSize: "13px",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: "var(--muted)",
                  marginBottom: "8px",
                  fontWeight: 600,
                }}
              >
                Recently Opened Test Canvases
              </h3>
              <ul className="file-list">
                {recent.map((r) => (
                  <li key={r.slug}>
                    <Link to={`/f/${r.slug}`} className="file-row">
                      <IconFile size={16} />
                      <span className="file-row-name">{r.name}</span>
                      <span className="muted">
                        {new Date(r.ts).toLocaleDateString()}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="section" id="features">
          <h2 className="section-title">
            Built for the messy middle of a project
          </h2>
          <p className="section-lede muted">
            Everything here exists because a whiteboard session needed it, not
            because a feature list did.
          </p>
          <div className="feature-grid">
            {FEATURES.map(({ Icon, title, body }) => (
              <article className="feature-card" key={title}>
                <span className="feature-icon">
                  <Icon size={20} />
                </span>
                <h3>{title}</h3>
                <p className="muted">{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section">
          <h2 className="section-title">Three steps to a shared canvas</h2>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="step-number" aria-hidden>
                  {i + 1}
                </span>
                <h3>{s.title}</h3>
                <p className="muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="section cta-section">
          <div className="cta-card">
            <IconSticky size={26} />
            <h2>Open a canvas and see</h2>
            <p className="muted">
              It takes one click. Bring people in whenever you&apos;re ready.
            </p>
            <div className="cta-actions">
              <button
                className="btn primary big"
                onClick={() => void create()}
                disabled={busy}
              >
                Start a canvas
              </button>
              <Link className="btn big" to="/tutorials">
                Read the guide
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />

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
