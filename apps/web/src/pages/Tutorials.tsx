import { useEffect } from "react";
import { Link } from "react-router-dom";
import { SiteFooter } from "../components/site/SiteFooter";
import { SiteNav } from "../components/site/SiteNav";
import {
  IconAudioNote,
  IconClock,
  IconExport,
  IconForce,
  IconImage,
  IconLink,
  IconPhysics,
  IconSticky,
  IconUsers,
} from "../components/icons";
import { SHORTCUTS } from "../lib/shortcuts";

const GUIDES = [
  {
    Icon: IconSticky,
    title: "Putting things on the canvas",
    steps: [
      "Pick a tool from the left rail, or press its letter — R for a rectangle, S for a sticky, T for text.",
      "Click once for a default size, or press and drag to draw the shape you want.",
      "Double-click any sticky or text object to edit it. Everyone sees each character as you type.",
      "Drag with the select tool. Hold Shift while clicking to build up a multi-object selection.",
    ],
  },
  {
    Icon: IconPhysics,
    title: "Throwing things around",
    steps: [
      "Switch to the throw tool (P) and drag an object, then let go mid-motion to send it flying.",
      "Objects collide with each other and slow to a stop. Wherever they settle is where they settle for everyone.",
      "The force tool (F) pulls nearby objects toward your pointer; hold Shift to push them away.",
      "Use it to gather a scattered board into a pile, or to fan a pile out.",
    ],
  },
  {
    Icon: IconAudioNote,
    title: "Recording a voice note",
    steps: [
      "Click the microphone in the toolbar and allow microphone access when the browser asks.",
      "Talk. Click the same button again to stop — the recording uploads and lands on the canvas as a card.",
      "Click the card to play it back. Drag it next to whatever it's about.",
      "If the browser refuses microphone access, everything else keeps working; only recording is unavailable.",
    ],
  },
  {
    Icon: IconImage,
    title: "Adding images",
    steps: [
      "Drag an image straight from your desktop onto the canvas, or use the image button in the toolbar.",
      "Large photos are scaled down in the browser before upload, so a 12MP photo doesn't slow the board.",
      "Drop position matters: the image lands where your pointer was.",
    ],
  },
  {
    Icon: IconUsers,
    title: "Working with other people",
    steps: [
      "Everyone's cursor is visible and labelled. Their viewport shows on the minimap so you can tell who is looking where.",
      "Click someone's avatar in the top bar to follow their view; press Escape to stop.",
      "Undo only ever undoes your own changes, so you can't accidentally roll back someone else's work.",
    ],
  },
  {
    Icon: IconLink,
    title: "Sharing and permissions",
    steps: [
      "Add teammates to a project by email from the Members dialog — they get every file in it.",
      "For people outside the project, create a share link on the file itself and choose view or edit.",
      "Revoke a link at any time; anyone holding it loses access immediately, including open sessions on reconnect.",
      "A view-only visitor can pan, zoom and read, but the server refuses their edits — the disabled controls aren't the enforcement.",
    ],
  },
  {
    Icon: IconClock,
    title: "Replaying a session",
    steps: [
      "Open the clock icon in the top bar to scrub the file's whole history.",
      "Drag the slider to any moment, or press play to watch the board build itself.",
      "Replay is read-only — it never changes the live canvas.",
    ],
  },
  {
    Icon: IconExport,
    title: "Getting work out",
    steps: [
      "Export gives you PNG for sharing, SVG for editing in a vector tool, and JSON for the raw object data.",
      "SVG exports embed images and wrap text with the real font metrics, so the file opens correctly offline.",
      "Exports always cover everything on the canvas, trimmed to its content.",
    ],
  },
];

export function Tutorials() {
  useEffect(() => {
    document.title = "Tutorials — CanvasTogether";
  }, []);

  return (
    <div className="site">
      <SiteNav />

      <main>
        <section className="page-hero">
          <p className="eyebrow">Guides</p>
          <h1>How to use CanvasTogether</h1>
          <p className="hero-lede">
            Short, practical walkthroughs of everything the canvas does — and
            the full keyboard reference at the bottom.
          </p>
        </section>

        <section className="section">
          <nav className="toc" aria-label="On this page">
            {GUIDES.map((g) => (
              <a
                key={g.title}
                href={`#${g.title.toLowerCase().replace(/[^a-z]+/g, "-")}`}
              >
                {g.title}
              </a>
            ))}
            <a href="#shortcuts">Keyboard shortcuts</a>
          </nav>

          <div className="guide-list">
            {GUIDES.map(({ Icon, title, steps }) => (
              <article
                className="guide-card"
                key={title}
                id={title.toLowerCase().replace(/[^a-z]+/g, "-")}
              >
                <header>
                  <span className="feature-icon">
                    <Icon size={19} />
                  </span>
                  <h2>{title}</h2>
                </header>
                <ol>
                  {steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        </section>

        <section className="section" id="shortcuts">
          <h2 className="section-title">Keyboard shortcuts</h2>
          <p className="section-lede muted">
            Press <kbd>?</kbd> on the canvas to bring this up without leaving
            your work.
          </p>
          <div className="shortcut-grid">
            {SHORTCUTS.map((group) => (
              <div className="shortcut-group" key={group.title}>
                <h3>{group.title}</h3>
                <dl>
                  {group.items.map((item) => (
                    <div className="shortcut-row" key={item.label}>
                      <dt>
                        {item.keys.map((k) => (
                          <kbd key={k}>{k}</kbd>
                        ))}
                      </dt>
                      <dd>{item.label}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </section>

        <section className="section cta-section">
          <div className="cta-card">
            <IconForce size={26} />
            <h2>Try it on something real</h2>
            <p className="muted">
              The fastest way to learn the canvas is to put a messy problem on
              it.
            </p>
            <div className="cta-actions">
              <Link className="btn primary big" to="/">
                Start a canvas
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
