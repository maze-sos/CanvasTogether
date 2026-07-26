import { useState } from "react";
import type { ProjectDetail } from "@rcic/shared";
import { api } from "../lib/api";
import { getUser } from "../lib/session";
import { Modal } from "./Modal";
import { IconPlus, IconTrash } from "./icons";

interface Props {
  project: ProjectDetail;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

export function MembersDialog({
  project,
  canManage,
  onClose,
  onChanged,
}: Props) {
  const me = getUser();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const invite = (e: React.FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    void run(async () => {
      await api.addMember(project.id, value, role);
      setEmail("");
    });
  };

  return (
    <Modal title={`Members of ${project.name}`} onClose={onClose} width={540}>
      <ul className="member-list">
        {project.members.map((m) => (
          <li key={m.userId}>
            <span
              className="avatar"
              style={{ background: m.color }}
              aria-hidden
            >
              {m.username.slice(0, 2).toUpperCase()}
            </span>
            <span className="member-id">
              <b>
                {m.username}
                {m.userId === me?.id && <span className="muted"> (you)</span>}
              </b>
              <span className="muted">{m.email ?? "no email"}</span>
            </span>

            {canManage && m.role !== "owner" ? (
              <select
                className="role-select"
                value={m.role}
                disabled={busy}
                aria-label={`Role for ${m.username}`}
                onChange={(e) =>
                  void run(() =>
                    api.updateMember(
                      project.id,
                      m.userId,
                      e.target.value as "editor" | "viewer",
                    ),
                  )
                }
              >
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
            ) : (
              <span className={`role-chip role-${m.role}`}>{m.role}</span>
            )}

            {canManage && m.role !== "owner" && (
              <button
                className="btn icon-only danger"
                disabled={busy}
                aria-label={`Remove ${m.username}`}
                title="Remove from project"
                onClick={() =>
                  void run(() => api.removeMember(project.id, m.userId))
                }
              >
                <IconTrash size={15} />
              </button>
            )}
          </li>
        ))}
      </ul>

      {canManage && (
        <form className="invite-row" onSubmit={invite}>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Their account email"
            aria-label="Email of the person to add"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "editor" | "viewer")}
            aria-label="Role for the new member"
          >
            <option value="editor">Can edit</option>
            <option value="viewer">Can view</option>
          </select>
          <button className="btn primary" type="submit" disabled={busy}>
            <IconPlus size={15} /> Add
          </button>
        </form>
      )}

      {canManage && (
        <p className="hint muted">
          They need a CanvasTogether account already — email invitations
          aren&apos;t sent yet. To include someone without one, share a link
          from the file instead.
        </p>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
