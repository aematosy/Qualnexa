import { useState } from "react";
import { Loader2 } from "lucide-react";

import type { ProjectManifest } from "../../types/api-project";
import type { GitHubLink } from "../../types/github";
import { api } from "../../lib/session";
import { Alert, Dialog } from "../ui";
import { GitHubLinkForm } from "./GitHubLinkForm";

/** Connects a project that already receives results to the workflow that produces them. */
export function GitHubLinkDialog({ project, repository, onClose, onSaved }: { project: ProjectManifest; repository?: string; onClose: () => void; onSaved: (project: ProjectManifest) => void }) {
  const [link, setLink] = useState<GitHubLink | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(init: RequestInit) {
    setSaving(true);
    setError(null);
    try {
      onSaved(await api<ProjectManifest>(`/api/projects/${encodeURIComponent(project.id)}/github`, init));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be saved.");
      setSaving(false);
    }
  }

  return (
    <Dialog title="Run it in GitHub" description="Qualnexa starts the workflow and its results come back here" onClose={() => { if (!saving) onClose(); }} width="max-w-xl"
      footer={(
        <>
          {project.github && <button type="button" disabled={saving} onClick={() => void send({ method: "DELETE" })} className="qn-btn qn-btn-danger mr-auto">Disconnect</button>}
          <button type="button" disabled={saving} onClick={onClose} className="qn-btn qn-btn-secondary">Cancel</button>
          <button type="button" disabled={!link || saving} onClick={() => void send({ method: "PUT", body: JSON.stringify(link) })} className="qn-btn qn-btn-primary">{saving && <Loader2 size={14} className="animate-spin" />}Save</button>
        </>
      )}>
      {error && <Alert className="mb-4">{error}</Alert>}
      <GitHubLinkForm initial={project.github ?? (repository ? { repository } : {})} onChange={setLink} />
    </Dialog>
  );
}
