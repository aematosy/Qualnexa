import { useEffect, useState } from "react";

import type { ProjectManifest } from "../../types/api-project";
import type { ExecutionParameters } from "../../types/execution";
import type { WorkflowInput } from "../../types/github";
import { api } from "../../lib/session";
import { Alert, Dialog, RowsSkeleton } from "../ui";

/** Asks for what the workflow of the project asks for; with nothing to ask, it goes straight on. */
export function GitHubRunDialog({ project, onClose, onConfirm }: { project: ProjectManifest; onClose: () => void; onConfirm: (parameters: ExecutionParameters) => void }) {
  const [inputs, setInputs] = useState<WorkflowInput[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const projectId = project.id;

  useEffect(() => {
    let cancelled = false;
    void api<WorkflowInput[]>(`/api/projects/${encodeURIComponent(projectId)}/github/inputs`).then((items) => {
      if (cancelled) return;
      if (items.length === 0) return onConfirm({});
      setInputs(items);
      setValues(Object.fromEntries(items.map((item) => [item.name, item.default ?? (item.type === "boolean" ? "false" : item.type === "choice" ? item.options?.[0] ?? "" : "")])));
    }).catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "The workflow could not be read."); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const set = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));
  const missing = inputs?.some((item) => item.required && !values[item.name]?.trim()) ?? true;

  return (
    <Dialog title={`Run ${project.name}`} description={`${project.github?.workflow} of ${project.github?.repository}, branch ${project.github?.branch}`} onClose={onClose} width="max-w-xl"
      footer={(
        <>
          <button type="button" onClick={onClose} className="qn-btn qn-btn-secondary">Cancel</button>
          <button type="submit" form="github-run" disabled={missing} className="qn-btn qn-btn-primary">Continue</button>
        </>
      )}>
      {error ? <Alert className="">{error}</Alert> : !inputs ? <RowsSkeleton rows={3} /> : (
        <form id="github-run" className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!missing) onConfirm(values); }}>
          {inputs.map((item) => item.type === "boolean" ? (
            <label key={item.name} className="flex items-center gap-2 text-[13px] font-medium">
              <input type="checkbox" checked={values[item.name] === "true"} onChange={(event) => set(item.name, String(event.target.checked))} className="h-4 w-4 accent-[var(--accent-fill)]" />{item.description ?? item.name}
            </label>
          ) : (
            <label key={item.name} className="block">
              <span className="mb-1.5 block text-[13px] font-medium">{item.name}{item.required && <span className="font-normal text-[var(--text-quaternary)]"> · required</span>}</span>
              {item.type === "choice" ? (
                <select value={values[item.name]} onChange={(event) => set(item.name, event.target.value)} className="qn-input w-full">{item.options?.map((option) => <option key={option}>{option}</option>)}</select>
              ) : <input type={item.type === "number" ? "number" : "text"} step="any" value={values[item.name] ?? ""} onChange={(event) => set(item.name, event.target.value)} className="qn-input w-full" />}
              {item.description && <span className="mt-1.5 block text-[12px] text-[var(--text-quaternary)]">{item.description}</span>}
            </label>
          ))}
        </form>
      )}
    </Dialog>
  );
}
