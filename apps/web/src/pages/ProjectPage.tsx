import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { ProjectDetail } from "@rcic/shared";
import { canEdit } from "@rcic/shared";
import { AppShell } from "../components/AppShell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MembersDialog } from "../components/MembersDialog";
import { ShareDialog } from "../components/ShareDialog";
import {
  IconFile,
  IconLink,
  IconPlus,
  IconTrash,
  IconUsers,
} from "../components/icons";
import { api } from "../lib/api";

export function ProjectPage() {
  const { projectId = "" } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newFile, setNewFile] = useState("");
  const [busy, setBusy] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [shareFor, setShareFor] = useState<{
    id: string;
    name: string;
    slug: string;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setProject(await api.project(projectId));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const mayEdit = project ? canEdit(project.role) : false;
  const isOwner = project?.role === "owner";

  const createFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFile.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const room = await api.createFile(projectId, name);
      setNewFile("");
      navigate(`/f/${room.slug}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const removeFile = async (fileId: string) => {
    await api.deleteFile(fileId);
    setPendingDelete(null);
    await load();
  };

  if (error && !project) {
    return (
      <AppShell>
        <div className="empty-panel">
          <h2>Can&apos;t open this project</h2>
          <p className="muted">{error}</p>
          <Link className="btn" to="/dashboard">
            Back to projects
          </Link>
        </div>
      </AppShell>
    );
  }

  if (!project) {
    return (
      <AppShell>
        <div className="card-grid">
          {[0, 1, 2].map((i) => (
            <div className="skeleton-card" key={i} aria-hidden />
          ))}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <nav className="crumbs">
        <Link to="/dashboard">Projects</Link>
        <span aria-hidden>/</span>
        <span>{project.name}</span>
      </nav>

      <div className="page-head">
        <div>
          <h1>{project.name}</h1>
          <p className="muted">
            {project.fileCount} {project.fileCount === 1 ? "file" : "files"} ·{" "}
            {project.memberCount}{" "}
            {project.memberCount === 1 ? "member" : "members"} · you are{" "}
            <span className={`role-chip role-${project.role}`}>
              {project.role}
            </span>
          </p>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={() => setMembersOpen(true)}>
            <IconUsers size={16} /> Members
          </button>
          {mayEdit && (
            <form
              className="inline-create"
              onSubmit={(e) => void createFile(e)}
            >
              <input
                value={newFile}
                onChange={(e) => setNewFile(e.target.value)}
                placeholder="New file name"
                maxLength={60}
                aria-label="New file name"
              />
              <button
                className="btn primary"
                type="submit"
                disabled={busy || !newFile.trim()}
              >
                <IconPlus size={16} /> New file
              </button>
            </form>
          )}
        </div>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {project.files.length === 0 ? (
        <div className="empty-panel">
          <IconFile size={30} />
          <h2>No files yet</h2>
          <p className="muted">
            {mayEdit
              ? "Create your first design file above."
              : "Nobody has added a file to this project yet."}
          </p>
        </div>
      ) : (
        <ul className="file-list">
          {project.files.map((f) => (
            <li key={f.id}>
              <div className="file-row">
                <Link to={`/f/${f.slug}`} className="file-row-main">
                  <IconFile size={16} />
                  <span className="file-row-name">{f.name}</span>
                </Link>
                <span className="muted">
                  {new Date(f.updatedAt).toLocaleDateString()}
                </span>
                {mayEdit && (
                  <span className="file-row-actions">
                    <button
                      className="btn icon-only"
                      title="Share this file"
                      aria-label={`Share ${f.name}`}
                      onClick={() =>
                        setShareFor({ id: f.id, name: f.name, slug: f.slug })
                      }
                    >
                      <IconLink size={15} />
                    </button>
                    <button
                      className="btn icon-only danger"
                      title="Delete this file"
                      aria-label={`Delete ${f.name}`}
                      onClick={() =>
                        setPendingDelete({ id: f.id, name: f.name })
                      }
                    >
                      <IconTrash size={15} />
                    </button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {membersOpen && (
        <MembersDialog
          project={project}
          canManage={isOwner}
          onClose={() => setMembersOpen(false)}
          onChanged={load}
        />
      )}
      {shareFor && (
        <ShareDialog file={shareFor} onClose={() => setShareFor(null)} />
      )}
      {pendingDelete && (
        <ConfirmDialog
          title="Delete this file?"
          destructive
          typeToConfirm={pendingDelete.name}
          confirmLabel="Delete file"
          body={
            <>
              <p>
                <b>{pendingDelete.name}</b> and its entire history will be
                removed for everyone in this project. This cannot be undone.
              </p>
            </>
          }
          onConfirm={() => removeFile(pendingDelete.id)}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </AppShell>
  );
}
