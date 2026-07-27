import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { FileSummary, ProjectSummary } from "@rcic/shared";
import { AppShell } from "../components/AppShell";
import { IconFile, IconFolder, IconPlus, IconUsers } from "../components/icons";
import { api } from "../lib/api";

function relativeTime(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function Dashboard() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [legacy, setLegacy] = useState<FileSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const load = useCallback(async () => {
    try {
      const [list, old] = await Promise.all([
        api.projects(),
        api.legacyFiles().catch(() => [] as FileSummary[]),
      ]);
      setProjects(list);
      setLegacy(old);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const project = await api.createProject(name);
      setProjects((current) => [project, ...(current ?? [])]);
      setNewName("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="muted">
            Organize design files and collaborate in real-time with team members.
          </p>
        </div>
      </div>

      <div className="project-create-card">
        <div className="pcc-info">
          <h3>Create New Project</h3>
          <p className="muted">Enter a title below to create a project workspace</p>
        </div>
        <form className="inline-create" onSubmit={(e) => void create(e)}>
          <div className="input-wrap">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Design System, Mobile App, Marketing…"
              maxLength={60}
              aria-label="New project name"
            />
            {!newName.trim() && (
              <span className="input-hint">Type a project title to enable creation</span>
            )}
          </div>
          <button
            className="btn primary"
            type="submit"
            disabled={creating || !newName.trim()}
            title={!newName.trim() ? "Please enter a project name first" : "Create project"}
          >
            <IconPlus size={16} /> {creating ? "Creating…" : "Create project"}
          </button>
        </form>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {projects === null ? (
        <div className="card-grid">
          {[0, 1, 2].map((i) => (
            <div className="skeleton-card" key={i} aria-hidden />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="empty-panel">
          <IconFolder size={30} />
          <h2>No projects yet</h2>
          <p className="muted">
            Create one above to start grouping your design files.
          </p>
        </div>
      ) : (
        <div className="card-grid">
          {projects.map((p) => (
            <Link className="project-card" key={p.id} to={`/p/${p.id}`}>
              <span className="project-card-icon">
                <IconFolder size={20} />
              </span>
              <b className="project-card-name">{p.name}</b>
              <span className="project-card-meta">
                <span>
                  <IconFile size={13} /> {p.fileCount}{" "}
                  {p.fileCount === 1 ? "file" : "files"}
                </span>
                <span>
                  <IconUsers size={13} /> {p.memberCount}
                </span>
              </span>
              <span className="project-card-foot">
                <span className={`role-chip role-${p.role}`}>{p.role}</span>
                <span className="muted">{relativeTime(p.updatedAt)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {legacy.length > 0 && (
        <section className="legacy-section">
          <h2>Loose canvases</h2>
          <p className="muted">
            Canvases you made before projects existed. They still work by link —
            open one and use “Move to project” to file it away.
          </p>
          <ul className="file-list">
            {legacy.map((f) => (
              <li key={f.id}>
                <Link to={`/f/${f.slug}`} className="file-row">
                  <IconFile size={16} />
                  <span className="file-row-name">{f.name}</span>
                  <span className="muted">{relativeTime(f.updatedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AppShell>
  );
}
