import { useCallback, useEffect, useState } from "react";
import type { ShareLinkSummary, SharePermission } from "@rcic/shared";
import { api } from "../lib/api";
import { Modal } from "./Modal";
import { IconCheck, IconLink, IconTrash } from "./icons";

interface Props {
  file: { id: string; name: string; slug: string };
  onClose: () => void;
}

function linkUrl(slug: string, token: string): string {
  return `${window.location.origin}/f/${slug}?share=${token}`;
}

export function ShareDialog({ file, onClose }: Props) {
  const [links, setLinks] = useState<ShareLinkSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLinks(await api.shareLinks(file.id));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [file.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (permission: SharePermission) => {
    setBusy(true);
    setError(null);
    try {
      const link = await api.createShareLink(file.id, permission);
      setLinks((current) => [link, ...(current ?? [])]);
      await copy(link);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (link: ShareLinkSummary) => {
    const url = linkUrl(file.slug, link.token);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(link.id);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard access can be denied (insecure origin, permissions). Select
      // the field so Ctrl+C works, rather than throwing up a window.prompt.
      setError(
        "Couldn't copy automatically — the link is selected, press Ctrl+C",
      );
      document
        .querySelector<HTMLInputElement>(`#share-url-${link.id}`)
        ?.select();
    }
  };

  const revoke = async (link: ShareLinkSummary) => {
    setBusy(true);
    try {
      await api.revokeShareLink(link.id);
      setLinks((current) => (current ?? []).filter((l) => l.id !== link.id));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Share “${file.name}”`} onClose={onClose} width={560}>
      <p className="muted">
        Anyone with a link can open this file without being a project member.
        Revoking a link locks them out immediately.
      </p>

      <div className="share-actions">
        <button
          className="btn"
          disabled={busy}
          onClick={() => void create("view")}
        >
          <IconLink size={15} /> New view-only link
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() => void create("edit")}
        >
          <IconLink size={15} /> New edit link
        </button>
      </div>

      {links === null ? (
        <p className="muted">Loading links…</p>
      ) : links.length === 0 ? (
        <p className="muted">No active links. Create one above.</p>
      ) : (
        <ul className="share-list">
          {links.map((l) => (
            <li key={l.id}>
              <span className={`perm-chip perm-${l.permission}`}>
                {l.permission === "edit" ? "Can edit" : "View only"}
              </span>
              <input
                id={`share-url-${l.id}`}
                className="share-url"
                readOnly
                value={linkUrl(file.slug, l.token)}
                onFocus={(e) => e.currentTarget.select()}
                aria-label={`Share link (${l.permission === "edit" ? "can edit" : "view only"})`}
              />
              <button className="btn" onClick={() => void copy(l)}>
                {copied === l.id ? <IconCheck size={15} /> : null}
                {copied === l.id ? "Copied" : "Copy"}
              </button>
              <button
                className="btn icon-only danger"
                disabled={busy}
                title="Revoke this link"
                aria-label="Revoke this link"
                onClick={() => void revoke(l)}
              >
                <IconTrash size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
