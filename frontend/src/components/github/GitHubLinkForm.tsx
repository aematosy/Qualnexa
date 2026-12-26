import { useEffect, useState } from "react";
import { Loader2, TriangleAlert } from "lucide-react";

import type { GitHubLink, GitHubRepository, GitHubWorkflow } from "../../types/github";
import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";
import { Alert } from "../ui";

const messageOf = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

/** Chooses which workflow of GitHub runs a project. Calls `onChange` with nothing until it can be used. */
export function GitHubLinkForm({ initial, onChange }: { initial?: Partial<GitHubLink>; onChange: (link: GitHubLink | undefined) => void }) {
  const [repositories, setRepositories] = useState<GitHubRepository[] | null>(null);
  const [workflows, setWorkflows] = useState<GitHubWorkflow[] | null>(null);
  const [repository, setRepository] = useState(initial?.repository ?? "");
  const [branch, setBranch] = useState(initial?.branch ?? "");
  const [writtenBranch, setWrittenBranch] = useState(initial?.branch ?? "");
  const [workflow, setWorkflow] = useState(initial?.workflow ?? "");
  const [membersCanRun, setMembersCanRun] = useState(initial?.membersCanRun ?? false);
  const [error, setError] = useState<string | null>(null);

  function chooseBranch(value: string) {
    setBranch(value);
    setWrittenBranch(value);
  }

  useEffect(() => {
    let cancelled = false;
    void api<GitHubRepository[]>("/api/github/repositories").then((items) => {
      if (cancelled) return;
      setRepositories(items);
      const known = items.find((item) => item.name.toLowerCase() === repository.toLowerCase()) ?? (items.length === 1 ? items[0] : undefined);
      setRepository(known?.name ?? "");
      if (known && !branch) chooseBranch(known.defaultBranch);
    }).catch((cause: unknown) => { if (!cancelled) setError(messageOf(cause, "The repositories could not be loaded.")); });
    return () => { cancelled = true; };
    // Once: the first values only choose among what arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!repositories || !repository || !branch) return;
    let cancelled = false;
    setWorkflows(null);
    setError(null);
    void api<GitHubWorkflow[]>(`/api/github/workflows?${new URLSearchParams({ repository, branch })}`).then((items) => {
      if (cancelled) return;
      setWorkflows(items);
      const usable = items.filter((item) => item.runnable);
      setWorkflow((current) => usable.some((item) => item.file === current) ? current : (usable.find((item) => item.publishes) ?? usable[0])?.file ?? "");
    }).catch((cause: unknown) => { if (!cancelled) setError(messageOf(cause, "The workflows could not be loaded.")); });
    return () => { cancelled = true; };
  }, [repositories, repository, branch]);

  const chosen = workflows?.find((item) => item.file === workflow && item.runnable);

  useEffect(() => {
    onChange(chosen ? { repository, workflow: chosen.file, branch, membersCanRun } : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, repository, branch, membersCanRun]);

  if (error && !repositories) {
    return <Alert className="">{error} <a href={formatRoute({ view: "SETTINGS", tab: "GITHUB" })} className="font-medium underline">Open Settings → GitHub</a></Alert>;
  }
  if (!repositories) return <p role="status" className="flex items-center gap-2 text-[13px] text-[var(--text-tertiary)]"><Loader2 size={14} className="animate-spin" />Asking GitHub for your repositories</p>;

  return (
    <div className="space-y-4">
      {error && <Alert className="">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_150px]">
        <label className="block min-w-0">
          <span className="mb-1.5 block text-[13px] font-medium">Repository</span>
          <select value={repository} className="qn-input w-full" onChange={(event) => {
            setRepository(event.target.value);
            chooseBranch(repositories.find((item) => item.name === event.target.value)?.defaultBranch ?? "");
          }}>
            <option value="" disabled>{repositories.length === 0 ? "The key sees none" : "Choose one"}</option>
            {repositories.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium">Branch</span>
          <input value={writtenBranch} onChange={(event) => setWrittenBranch(event.target.value)} onBlur={() => chooseBranch(writtenBranch.trim())} disabled={!repository} className="qn-input w-full font-mono" />
        </label>
      </div>

      {repository && branch && (workflows ? (
        workflows.some((item) => item.runnable) ? (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Workflow that runs the tests</span>
            <select value={workflow} onChange={(event) => setWorkflow(event.target.value)} className="qn-input w-full">
              {workflows.map((item) => <option key={item.file} value={item.file} disabled={!item.runnable}>{item.name} ({item.file}){item.runnable ? "" : ": cannot be started by hand"}</option>)}
            </select>
          </label>
        ) : <p className="text-[13px] leading-5 text-[var(--badge-orange-text)]">{workflows.length === 0 ? "This repository has no workflows." : "None of its workflows can be started by hand. Add workflow_dispatch to the triggers of the one that runs the tests."}</p>
      ) : !error && <p role="status" className="flex items-center gap-2 text-[13px] text-[var(--text-tertiary)]"><Loader2 size={14} className="animate-spin" />Reading its workflows</p>)}

      {chosen && !chosen.publishes && (
        <p className="flex items-start gap-2 text-[12.5px] leading-5 text-[var(--badge-orange-text)]"><TriangleAlert size={14} className="mt-0.5 shrink-0" /><span>It runs, but it does not seem to send its results here yet. The steps to add are in Integrations.</span></p>
      )}

      <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
        <input type="checkbox" checked={membersCanRun} onChange={(event) => setMembersCanRun(event.target.checked)} className="h-4 w-4 accent-[var(--accent-fill)]" />
        Members of the team can run it, not only administrators
      </label>
    </div>
  );
}
