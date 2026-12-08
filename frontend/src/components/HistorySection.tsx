import {
  History,
  Loader2,
} from "lucide-react";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import type {
  ProjectManifest,
} from "../types/api-project";

import type {
  ExecutionJobStatus,
  ExecutionListPage,
  ExecutionSummary,
} from "../types/execution-job";

import {
  describeSelection,
  formatDuration,
} from "../lib/execution-format.ts";

import {
  JobStatusPill,
} from "./JobStatusPill";

import {
  CiOriginBadge,
} from "./CiOriginBadge";

const PAGE_SIZE = 25;

const ACTIVE_REFRESH_MS = 5000;

const STATUS_FILTERS: ExecutionJobStatus[] = [
  "RUNNING",
  "PASSED",
  "FAILED",
  "ERROR",
  "TIMEOUT",
  "CANCELLED",
];

type Props = {
  projects: ProjectManifest[];
  onOpenJob: (jobId: string) => void;
  /** Changes when an execution may have changed (e.g. its dialog closed). */
  refreshKey: number;
};

async function fetchHistory(params: {
  projectId: string;
  statuses: ExecutionJobStatus[];
  branch: string;
  environment: string;
  limit: number;
  cursor?: string | undefined;
}): Promise<ExecutionListPage> {
  const query = new URLSearchParams();

  if (params.projectId) {
    query.set("projectId", params.projectId);
  }

  if (params.branch) {
    query.set("branch", params.branch);
  }

  if (params.environment) {
    query.set("environment", params.environment);
  }

  for (const status of params.statuses) {
    query.append("status", status);
  }

  query.set("limit", String(params.limit));

  if (params.cursor) {
    query.set("cursor", params.cursor);
  }

  const response = await fetch(`/api/executions?${query.toString()}`);

  if (!response.ok) {
    throw new Error("Unable to load the execution history.");
  }

  return (await response.json()) as ExecutionListPage;
}

function formatStart(execution: ExecutionSummary): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(execution.startedAt ?? execution.createdAt));
}

/** Paginated, filterable execution history (GET /api/executions). */
export function HistorySection({ projects, onOpenJob, refreshKey }: Props) {
  const [projectId, setProjectId] = useState("");
  const [statuses, setStatuses] = useState<ExecutionJobStatus[]>([]);
  const [branch, setBranch] = useState("");
  const [environment, setEnvironment] = useState("");
  const [facets, setFacets] = useState<{ branches: string[]; environments: string[] }>({ branches: [], environments: [] });
  const [items, setItems] = useState<ExecutionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reloads from the first page, keeping as many rows as are shown.
  const reload = useCallback(async (rows: number) => {
    try {
      const page = await fetchHistory({ projectId, statuses, branch, environment, limit: Math.min(Math.max(rows, PAGE_SIZE), 200) });
      setItems(page.items);
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Unable to load the execution history.");
    } finally {
      setLoading(false);
    }
  }, [projectId, statuses, branch, environment]);

  // Branches and environments seen in the history, for the filters.
  useEffect(() => {
    void fetch(`/api/executions/facets${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`)
      .then(async (response) => (response.ok ? setFacets((await response.json()) as { branches: string[]; environments: string[] }) : undefined))
      .catch(() => undefined);
  }, [projectId, refreshKey]);

  useEffect(() => {
    setLoading(true);
    void reload(PAGE_SIZE);
  }, [reload, refreshKey]);

  const hasActive = items.some((item) => item.status === "QUEUED" || item.status === "RUNNING");

  useEffect(() => {
    if (!hasActive) {
      return undefined;
    }

    const timer = setTimeout(() => void reload(items.length), ACTIVE_REFRESH_MS);
    return () => clearTimeout(timer);
  }, [hasActive, items, reload]);

  async function loadMore() {
    if (!nextCursor) {
      return;
    }

    setLoadingMore(true);

    try {
      const page = await fetchHistory({ projectId, statuses, branch, environment, limit: PAGE_SIZE, cursor: nextCursor });
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Unable to load the execution history.");
    } finally {
      setLoadingMore(false);
    }
  }

  function toggleStatus(status: ExecutionJobStatus) {
    setStatuses((current) => current.includes(status) ? current.filter((item) => item !== status) : [...current, status]);
  }

  const filtered = projectId !== "" || statuses.length > 0 || branch !== "" || environment !== "";

  return (
    <>
      <section className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-semibold tracking-tight">History</h2>
          <p className="mt-1.5 text-[13px] text-[var(--text-tertiary)]">Every execution, newest first: what ran, how it ended and its results.</p>
        </div>
        <button type="button" onClick={() => { setLoading(true); void reload(items.length); }} className="rounded-full border border-[var(--hairline-strong)] bg-[var(--surface)] px-4 py-2.5 text-[13px] font-medium transition hover:border-[var(--hairline-strong)] hover:bg-[var(--fill-quaternary)]">
          Refresh
        </button>
      </section>

      <section className="glass-panel mb-4 flex flex-wrap items-center gap-3 rounded-[20px] border border-[var(--hairline)] px-4 py-3">
        <select aria-label="Filter by project" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[12.5px] outline-none focus:ring-2 focus:ring-[#0a84ff]/25">
          <option value="">All projects</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <select aria-label="Filter by branch" value={branch} onChange={(event) => setBranch(event.target.value)} disabled={facets.branches.length === 0} className="rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[12.5px] outline-none focus:ring-2 focus:ring-[#0a84ff]/25 disabled:opacity-50">
          <option value="">All branches</option>
          {facets.branches.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select aria-label="Filter by environment" value={environment} onChange={(event) => setEnvironment(event.target.value)} disabled={facets.environments.length === 0} className="rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-2 text-[12.5px] outline-none focus:ring-2 focus:ring-[#0a84ff]/25 disabled:opacity-50">
          <option value="">All environments</option>
          {facets.environments.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <div className="h-6 w-px bg-[var(--hairline)]" />
        {STATUS_FILTERS.map((status) => {
          const selected = statuses.includes(status);
          return (
            <button key={status} type="button" aria-pressed={selected} onClick={() => toggleStatus(status)} className={`rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition ${selected ? "border-[#0a84ff] bg-[#0a84ff] text-white" : "border-[var(--hairline-strong)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--fill-quaternary)]"}`}>
              {status.charAt(0) + status.slice(1).toLowerCase()}
            </button>
          );
        })}
      </section>

      {error && (
        <div className="mb-4 rounded-[14px] border border-[#ff3b30]/30 bg-[#ff3b30]/10 px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>
      )}

      <section className="glass-panel overflow-hidden rounded-[22px] border border-[var(--hairline)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.06)]">
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-6 py-10 text-[13px] text-[var(--text-quaternary)]">
            <Loader2 size={15} className="animate-spin" />
            Loading execution history...
          </div>
        ) : items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <History size={28} className="mx-auto text-[var(--text-quinary)]" />
            <div className="mt-3 text-[14px] font-medium">{filtered ? "No executions match these filters" : "No execution history yet"}</div>
            <div className="mt-1 text-[12.5px] text-[var(--text-quaternary)]">{filtered ? "Change the project, branch, environment or status filters." : "Run a project or publish results from CI to start building historical execution data."}</div>
          </div>
        ) : (
          <div className="divide-y divide-[var(--hairline)]">
            {items.map((execution) => (
              <button key={execution.id} type="button" onClick={() => onOpenJob(execution.id)} title={execution.error ?? undefined} className="grid w-full grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_auto_auto] items-center gap-4 px-6 py-3.5 text-left transition hover:bg-[var(--fill-quinary)]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]">{execution.projectName}</div>
                    <JobStatusPill status={execution.status} />
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-[var(--text-quaternary)]">
                    {execution.frameworks.join(", ") || "Custom command"} · {execution.environment ?? "Default environment"} · {formatStart(execution)}
                  </div>
                </div>
                <div className="min-w-0">
                  {execution.ci
                    ? <CiOriginBadge ci={execution.ci} compact />
                    : <div className="truncate font-mono text-[12px] text-[var(--text-secondary)]">{describeSelection(execution.selection)}</div>}
                  {(execution.plannedTestCount ?? 0) > 0 && <div className="text-[11px] text-[var(--text-quaternary)]">{execution.plannedTestCount} planned</div>}
                </div>
                <div className="text-right text-[12px]">
                  {execution.result ? (
                    <span className="font-medium">
                      <span className="text-[var(--badge-green-text)]">{execution.result.passed}</span>
                      <span className="text-[var(--text-quaternary)]"> / </span>
                      <span className={execution.result.failed > 0 ? "text-[var(--badge-red-text)]" : "text-[var(--text-quaternary)]"}>{execution.result.failed}</span>
                      <span className="text-[var(--text-quaternary)]"> of {execution.result.total}</span>
                    </span>
                  ) : (
                    <span className="text-[var(--text-quaternary)]">No results</span>
                  )}
                </div>
                <div className="w-14 text-right text-[12px] text-[var(--text-quaternary)]">{formatDuration(execution.durationMs)}</div>
              </button>
            ))}
          </div>
        )}
      </section>

      {nextCursor && (
        <div className="mt-4 flex justify-center">
          <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="flex items-center gap-2 rounded-full border border-[var(--hairline-strong)] bg-[var(--surface)] px-5 py-2 text-[12.5px] font-medium transition hover:bg-[var(--fill-quaternary)] disabled:opacity-60">
            {loadingMore && <Loader2 size={14} className="animate-spin" />}
            Load more
          </button>
        </div>
      )}
    </>
  );
}
