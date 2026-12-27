import { useCallback, useEffect, useState } from "react";
import { ChevronDown, FileCheck2, FolderGit2, Laptop, Loader2, Play, Plus, Workflow } from "lucide-react";

import type { ProjectManifest } from "../../types/api-project";
import type { ExecutionSummary } from "../../types/execution-job";
import { formatRelativeTime } from "../../lib/analytics-format";
import { stateOf, type PipelineState } from "../../lib/pipeline-steps";
import { api } from "../../lib/session";
import { GitHubMark } from "../auth/brand-icons";
import { CiOriginBadge } from "../CiOriginBadge";
import { JobStatusPill } from "../JobStatusPill";
import { Logo } from "../shell/Logo";
import { Alert, EmptyState, PageHeader, RefreshButton, RowsSkeleton, Section } from "../ui";
import { PipelineSetup } from "./PipelineSetup";
import "./integrations.css";

interface Integration { projectId: string; activeKeys: number; keyUsed: boolean; last?: ExecutionSummary }

const REFRESH_MS = 6_000;
const NEW = "new";
const STATE: Record<PipelineState, { label: string; dot: string; text: string }> = {
  RECEIVING: { label: "Receiving results", dot: "var(--status-passed)", text: "text-[var(--badge-green-text)]" },
  WAITING: { label: "Waiting for the first result", dot: "var(--status-running)", text: "text-[var(--accent-strong)]" },
  NOT_CONNECTED: { label: "Not connected", dot: "var(--hairline-heavy)", text: "text-[var(--text-tertiary)]" },
};

/** What happens, in one line: the pipeline runs the tests and their results come here. */
function Flow({ state, provider }: { state: PipelineState; provider?: string | undefined }) {
  return (
    <div className="qi-flow" data-state={state} role="img" aria-label={`Your pipeline runs the tests and sends the results to Qualnexa. ${STATE[state].label}.`}>
      <span className="qi-node"><span>{provider === "github" ? <GitHubMark size={24} /> : <Workflow size={23} />}</span><span>Your pipeline</span></span>
      <span className="qi-line"><i /></span>
      <span className="qi-node"><span><FileCheck2 size={23} /></span><span>Runs the tests</span></span>
      <span className="qi-line qi-late"><i /></span>
      <span className="qi-node"><span><Logo size={30} />{state === "RECEIVING" && <span className="absolute -right-1 -top-1 h-3 w-3"><span className="qn-ping" /><span className="absolute inset-0 rounded-full border-2 border-[var(--surface)] bg-[var(--status-passed)]" /></span>}</span><span>Qualnexa</span></span>
    </div>
  );
}

function NewPipeline({ onCreated, onCancel }: { onCreated: (project: ProjectManifest) => void; onCancel?: (() => void) | undefined }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      onCreated(await api<ProjectManifest>("/api/projects/ci", { method: "POST", body: JSON.stringify({ name: name.trim() }) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be created.");
      setBusy(false);
    }
  }

  return (
    <Section title="Connect a pipeline" description="For tests that run in GitHub Actions, GitLab, Jenkins or another one">
      <div className="mx-auto max-w-xl py-4"><Flow state="NOT_CONNECTED" /></div>
      {error && <Alert className="mb-3">{error}</Alert>}
      <form className="mx-auto max-w-xl" onSubmit={(event) => { event.preventDefault(); if (name.trim() && !busy) void create(); }}>
        <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Name of the project</span>
          <input autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="The one of your repository, for example checkout-web" className="qn-input w-full" />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          {onCancel && <button type="button" onClick={onCancel} className="qn-btn qn-btn-secondary">Cancel</button>}
          <button type="submit" disabled={!name.trim() || busy} className="qn-btn qn-btn-primary">{busy && <Loader2 size={14} className="animate-spin" />}Continue</button>
        </div>
      </form>
    </Section>
  );
}

function RecentResults({ projectId, lastId, onOpenReport }: { projectId: string; lastId: string; onOpenReport: (executionId: string) => void }) {
  const [recent, setRecent] = useState<ExecutionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stopped = false;
    api<ExecutionSummary[]>(`/api/ingest/recent?projectId=${encodeURIComponent(projectId)}`).then((items) => {
      if (stopped) return;
      setRecent(items);
      setNow(Date.now());
      setError(null);
    }).catch((cause: unknown) => { if (!stopped) setError(cause instanceof Error ? cause.message : "The results could not be loaded."); });
    return () => { stopped = true; };
  }, [projectId, lastId]);

  return (
    <Section title="Latest results" flush>
      {error ? <Alert className="m-4">{error}</Alert> : !recent ? <RowsSkeleton rows={3} /> : (
        <ul className="divide-y divide-[var(--hairline)]">
          {recent.slice(0, 8).map((run) => (
            <li key={run.id}>
              <button type="button" onClick={() => onOpenReport(run.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left transition hover:bg-[var(--fill-quinary)]">
                <JobStatusPill status={run.status} />
                {run.ci && <CiOriginBadge ci={run.ci} compact />}
                {run.environment && <span className="rounded-chip bg-[var(--fill-tertiary)] px-2 py-0.5 text-[11px] text-[var(--text-tertiary)]">{run.environment}</span>}
                <span className="ml-auto text-[12px] tabular-nums text-[var(--text-tertiary)]">{run.result ? `${run.result.passed} of ${run.result.total} passed` : run.error ?? ""} · {formatRelativeTime(run.createdAt, now)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Integrations: the pipelines that send their results here. What runs on a computer needs none. */
export function IntegrationsView({ projects, canManageTokens, onProjectCreated, onOpenReport, onOpenProject }: { projects: ProjectManifest[]; canManageTokens: boolean; onProjectCreated: (project: ProjectManifest) => void; onOpenReport: (executionId: string) => void; onOpenProject: (projectId: string) => void }) {
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  /** Local projects whose pipeline someone wants to connect too. */
  const [alsoPipeline, setAlsoPipeline] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setIntegrations(await api<Integration[]>("/api/integrations"));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The integrations could not be loaded.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const of = (id: string) => integrations?.find((item) => item.projectId === id);
  const isPipeline = (project: ProjectManifest) => project.source.type === "CI" || Boolean(of(project.id)) || project.id === alsoPipeline;
  const pipelines = projects.filter(isPipeline);
  const locals = projects.filter((project) => !isPipeline(project));

  const selected = chosen === NEW ? undefined : projects.find((project) => project.id === chosen) ?? pipelines[0];
  const integration = selected && of(selected.id);
  const state = stateOf(integration);
  const local = selected && !isPipeline(selected);

  // Only while someone waits for the first result, and looks at the page.
  useEffect(() => {
    if (state !== "WAITING") return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [state, load]);

  function choose(id: string) {
    setChosen(id);
    setSetupOpen(false);
  }

  const item = (project: ProjectManifest) => {
    const look = STATE[stateOf(of(project.id))];
    const pipeline = isPipeline(project);
    return (
      <li key={project.id}>
        <button type="button" onClick={() => choose(project.id)} aria-current={project.id === selected?.id} className={`flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left transition ${project.id === selected?.id ? "bg-[var(--accent-soft-surface)]" : "hover:bg-[var(--fill-quaternary)]"}`}>
          {pipeline ? <Workflow size={15} className="shrink-0 text-[var(--text-tertiary)]" /> : <FolderGit2 size={15} className="shrink-0 text-[var(--text-tertiary)]" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{project.name}</span>
            {pipeline && <span className={`flex items-center gap-1.5 text-[12px] ${look.text}`}><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: look.dot }} />{look.label}</span>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="qn-page">
      <PageHeader title="Integrations" description="Brings here the results of the tests that run in GitHub Actions, GitLab or Jenkins">
        <RefreshButton loading={loading} onClick={() => { setLoading(true); void load().finally(() => setLoading(false)); }} />
        {pipelines.length > 0 && <button type="button" onClick={() => choose(NEW)} className="qn-btn qn-btn-primary"><Plus size={14} />Connect a pipeline</button>}
      </PageHeader>

      {error && <Alert onRetry={() => void load()}>{error}</Alert>}

      {!integrations ? !error && <div className="panel rounded-panel"><RowsSkeleton rows={4} /></div> : (
        <div className="grid items-start gap-5 xl:grid-cols-[290px_minmax(0,1fr)]">
          <aside className="space-y-4">
            {pipelines.length > 0 && (
              <nav aria-label="Pipelines" className="panel rounded-panel p-2">
                <h2 className="px-3 pb-1.5 pt-2 text-[12px] font-semibold text-[var(--text-tertiary)]">Pipelines</h2>
                <ul className="space-y-0.5">{pipelines.map(item)}</ul>
              </nav>
            )}
            {locals.length > 0 && (
              <nav aria-label="On a computer" className="panel rounded-panel p-2">
                <h2 className="px-3 pt-2 text-[12px] font-semibold text-[var(--text-tertiary)]">On your computer</h2>
                <p className="px-3 pb-1.5 text-[12px] leading-[18px] text-[var(--text-quaternary)]">You run them from Projects. They need no key.</p>
                <ul className="space-y-0.5">{locals.map(item)}</ul>
              </nav>
            )}
          </aside>

          <div key={selected?.id ?? NEW} className="qn-stagger min-w-0 space-y-5">
            {!selected ? (
              <NewPipeline onCreated={(project) => { onProjectCreated(project); choose(project.id); void load(); }} onCancel={pipelines.length > 0 ? () => setChosen(null) : undefined} />
            ) : local ? (
              <section className="panel rounded-panel">
                <EmptyState icon={<Laptop size={24} />} title={`${selected.name} runs on your computer`}
                  action={(
                    <div className="flex flex-wrap justify-center gap-2">
                      <button type="button" onClick={() => onOpenProject(selected.id)} className="qn-btn qn-btn-primary"><Play size={14} />Open the project</button>
                      <button type="button" onClick={() => setAlsoPipeline(selected.id)} className="qn-btn qn-btn-secondary"><Workflow size={14} />It also runs in a pipeline</button>
                    </div>
                  )}>
                  There is nothing to connect here: its results are already saved when you run it. Connect it only if a pipeline runs these tests too.
                </EmptyState>
              </section>
            ) : (
              <>
                <section className="panel rounded-panel p-5">
                  <header className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-[17px] font-semibold tracking-[-0.015em]">{selected.name}</h2>
                    <span className={`inline-flex items-center gap-2 text-[13px] font-medium ${STATE[state].text}`}><span className="h-2 w-2 rounded-full" style={{ background: STATE[state].dot }} />{STATE[state].label}</span>
                  </header>
                  <div className="mx-auto max-w-2xl pb-1 pt-6"><Flow state={state} provider={integration?.last?.ci?.provider} /></div>
                </section>

                {integration?.last && <RecentResults projectId={selected.id} lastId={integration.last.id} onOpenReport={onOpenReport} />}

                <section className="panel rounded-panel">
                  {state === "RECEIVING" ? (
                    <button type="button" aria-expanded={setupOpen} onClick={() => setSetupOpen((open) => !open)} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
                      <span><span className="block text-[14px] font-semibold">Keys and steps</span><span className="block text-[12px] text-[var(--text-tertiary)]">To change its key, or to connect another pipeline to this project</span></span>
                      <ChevronDown size={17} className={`shrink-0 transition-transform duration-300 ${setupOpen ? "rotate-180" : ""}`} />
                    </button>
                  ) : <h2 className="px-5 pt-4 text-[14px] font-semibold">Connect it in four steps</h2>}
                  <div className="qn-collapse" data-open={state !== "RECEIVING" || setupOpen} inert={state === "RECEIVING" && !setupOpen}>
                    <div><div className="p-5"><PipelineSetup project={selected} canManage={canManageTokens} last={integration?.last} receiving={state === "RECEIVING"} onChanged={() => void load()} onOpenReport={onOpenReport} /></div></div>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
