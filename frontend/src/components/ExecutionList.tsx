import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Loader2, Search } from "lucide-react";

import type { ProjectManifest } from "../types/api-project";
import type { ExecutionJobStatus, ExecutionSummary } from "../types/execution-job";
import { describeRun, formatDateTime, formatDuration } from "../lib/execution-format";
import { fetchExecutions, isActive } from "../lib/executions-api";
import { HOSTED } from "../lib/platform";
import { onlyResults } from "../lib/project-source";
import { CiOriginBadge } from "./CiOriginBadge";
import { JobStatusPill, jobStatusLabel } from "./JobStatusPill";
import { Alert, EmptyState, RowsSkeleton } from "./ui";

const PAGE_SIZE = 25;
const MAX_ROWS = 200;
const ACTIVE_REFRESH_MS = 5000;

const STATUSES: ExecutionJobStatus[] = ["RUNNING", "PASSED", "FAILED", "NO_RESULTS", "ERROR", "TIMEOUT", "CANCELLED"];

type Sort = "NEWEST" | "OLDEST" | "LONGEST" | "WORST";

const SORTS: Record<Sort, { label: string; compare: (left: ExecutionSummary, right: ExecutionSummary) => number }> = {
  NEWEST: { label: "Newest first", compare: (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) },
  OLDEST: { label: "Oldest first", compare: (left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) },
  LONGEST: { label: "Longest first", compare: (left, right) => (right.durationMs ?? -1) - (left.durationMs ?? -1) },
  WORST: { label: "Lowest pass rate first", compare: (left, right) => passRate(left) - passRate(right) },
};

function passRate(run: ExecutionSummary): number {
  return run.result && run.result.total > 0 ? run.result.passed / run.result.total : 2;
}

interface Props {
  /** Fixed project; without it the list covers every project and can be filtered by one. */
  project?: ProjectManifest;
  projects?: ProjectManifest[];
  /** Changes when an execution may have changed. */
  refreshKey: string;
  onOpen: (job: ExecutionSummary) => void;
}

/** Executions with server-side filters and paging, for the history and for one project. */
export function ExecutionList({ project, projects = [], refreshKey, onOpen }: Props) {
  const [chosenProject, setChosenProject] = useState("");
  const [statuses, setStatuses] = useState<ExecutionJobStatus[]>([]);
  const [branch, setBranch] = useState("");
  const [environment, setEnvironment] = useState("");
  const [text, setText] = useState("");
  const [sort, setSort] = useState<Sort>("NEWEST");
  const [facets, setFacets] = useState<{ branches: string[]; environments: string[] }>({ branches: [], environments: [] });
  const [items, setItems] = useState<ExecutionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the latest request may write: a slow answer for old filters is dropped.
  const request = useRef(0);
  const rows = useRef(PAGE_SIZE);

  const projectId = project?.id ?? chosenProject;
  const query = useMemo(() => ({ projectId, statuses, branch, environment }), [projectId, statuses, branch, environment]);

  const reload = useCallback(async () => {
    const id = ++request.current;
    try {
      const page = await fetchExecutions({ ...query, limit: Math.min(rows.current, MAX_ROWS) });
      if (id !== request.current) return;
      setItems(page.items);
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      if (id === request.current) setError(cause instanceof Error ? cause.message : "Unable to load the executions.");
    } finally {
      if (id === request.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [query]);

  useEffect(() => {
    rows.current = PAGE_SIZE;
    setLoading(true);
  }, [query]);

  useEffect(() => { void reload(); }, [reload, refreshKey]);

  useEffect(() => {
    void fetch(`/api/executions/facets${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`)
      .then(async (response) => { if (response.ok) setFacets((await response.json()) as typeof facets); })
      .catch(() => undefined);
  }, [projectId, refreshKey]);

  const active = items.some((item) => isActive(item.status));
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void reload(), ACTIVE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, reload]);

  async function loadMore() {
    if (!nextCursor) return;
    const id = ++request.current;
    setLoadingMore(true);
    try {
      const page = await fetchExecutions({ ...query, limit: PAGE_SIZE, cursor: nextCursor });
      if (id !== request.current) return;
      setItems((current) => {
        rows.current = current.length + page.items.length;
        return [...current, ...page.items];
      });
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (id === request.current) setError(cause instanceof Error ? cause.message : "Unable to load the executions.");
    } finally {
      if (id === request.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  const search = text.trim().toLowerCase();
  const shown = items
    .filter((item) => !search || [item.id, item.projectName, describeRun(item), item.environment, item.ci?.branch, item.ci?.commit, item.ci?.commitMessage, item.error].some((value) => value?.toLowerCase().includes(search)))
    .sort(SORTS[sort].compare);
  const filtered = statuses.length > 0 || branch !== "" || environment !== "" || chosenProject !== "";
  const partial = nextCursor !== undefined && (search !== "" || sort !== "NEWEST");

  function clear() {
    setChosenProject("");
    setStatuses([]);
    setBranch("");
    setEnvironment("");
    setText("");
  }

  return (
    <section className="panel overflow-hidden rounded-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] p-3">
        <label className="qn-input flex min-w-[180px] flex-1 items-center gap-2 sm:max-w-[240px]">
          <Search size={14} className="shrink-0 text-[var(--text-quaternary)]" />
          <input value={text} onChange={(event) => setText(event.target.value)} aria-label="Find an execution" placeholder="Find in this list" className="w-full bg-transparent outline-none placeholder:text-[var(--text-quaternary)]" />
        </label>
        {!project && (
          <select aria-label="Project" value={chosenProject} onChange={(event) => { setChosenProject(event.target.value); setBranch(""); setEnvironment(""); }} className="qn-input max-w-[200px]">
            <option value="">All projects</option>
            {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        )}
        {(facets.branches.length > 0 || branch) && (
          <select aria-label="Branch" value={branch} onChange={(event) => setBranch(event.target.value)} className="qn-input max-w-[180px]">
            <option value="">All branches</option>
            {facets.branches.map((item) => <option key={item}>{item}</option>)}
          </select>
        )}
        {(facets.environments.length > 0 || environment) && (
          <select aria-label="Environment" value={environment} onChange={(event) => setEnvironment(event.target.value)} className="qn-input max-w-[180px]">
            <option value="">All environments</option>
            {facets.environments.map((item) => <option key={item}>{item}</option>)}
          </select>
        )}
        <select aria-label="Order" value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="qn-input">
          {Object.entries(SORTS).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}
        </select>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Status">
          {STATUSES.map((status) => {
            const chosen = statuses.includes(status);
            return <button key={status} type="button" aria-pressed={chosen} onClick={() => setStatuses((current) => (chosen ? current.filter((item) => item !== status) : [...current, status]))} className={`h-7 rounded-chip px-2.5 text-[12.5px] transition-colors ${chosen ? "bg-[var(--accent-soft-surface)] font-medium text-[var(--accent-strong)]" : "text-[var(--text-tertiary)] hover:bg-[var(--fill-tertiary)] hover:text-[var(--text-primary)]"}`}>{jobStatusLabel(status)}</button>;
          })}
        </div>
      </div>

      {error && <Alert className="m-3" onRetry={() => void reload()}>{error}</Alert>}

      {loading && items.length === 0 ? <RowsSkeleton rows={8} /> : shown.length === 0 ? (
        !error && <EmptyState icon={<History size={24} />} title={filtered || search ? "No execution matches" : "No executions yet"} action={filtered || search ? <button type="button" onClick={clear} className="qn-btn qn-btn-secondary">Clear filters</button> : undefined}>
          {filtered || search ? undefined : (project ? onlyResults(project.source.type, HOSTED) : HOSTED) ? <>The runs arrive from your pipelines. <a href="#/integrations" className="font-medium text-[var(--accent-strong)]">Open Integrations</a> for the token and the steps.</> : "Run the tests or publish results from CI and they stay here."}
        </EmptyState>
      ) : (
        <div className={`overflow-x-auto transition-opacity duration-150 ${loading ? "opacity-60" : ""}`}>
          <table className="qn-table min-w-[820px]">
            <thead><tr><th>{project ? "What ran" : "Project"}</th>{!project && <th>What ran</th>}<th>Status</th><th>Environment</th><th className="text-right">Tests passed</th><th className="text-right">Duration</th><th className="text-right">Started</th></tr></thead>
            <tbody>
              {shown.map((item) => {
                const ran = item.ci ? <CiOriginBadge ci={item.ci} compact /> : <span className="block max-w-[340px] truncate" title={describeRun(item)}>{describeRun(item)}</span>;
                return (
                  <tr key={item.id} data-href onClick={() => onOpen(item)} title={item.error}>
                    <td><button type="button" className="block text-left font-medium">{project ? ran : item.projectName}</button><span className="text-[12px] text-[var(--text-quaternary)]">{item.frameworks.join(", ") || (item.trigger === "CI" ? "Framework not reported" : "Custom command")}</span></td>
                    {!project && <td className="text-[var(--text-secondary)]">{ran}</td>}
                    <td><JobStatusPill status={item.status} /></td>
                    <td className={item.environment ? "" : "text-[var(--text-quaternary)]"}>{item.environment ?? "Default"}</td>
                    <td className="whitespace-nowrap text-right tabular-nums">{item.result ? <><span className="font-medium">{item.result.passed}</span><span className="text-[var(--text-quaternary)]"> of {item.result.total}</span>{item.result.failed > 0 && <span className="text-[var(--badge-red-text)]"> · {item.result.failed} failed</span>}</> : <span className="text-[var(--text-quaternary)]">–</span>}</td>
                    <td className="whitespace-nowrap text-right tabular-nums text-[var(--text-secondary)]">{formatDuration(item.durationMs)}</td>
                    <td className="whitespace-nowrap text-right text-[var(--text-tertiary)]">{formatDateTime(item.startedAt ?? item.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {(nextCursor || partial) && (
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-[var(--hairline)] p-3">
          {partial && <span className="text-[12.5px] text-[var(--text-tertiary)]">Searching and ordering the {items.length} loaded so far.</span>}
          <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="qn-btn qn-btn-secondary qn-btn-sm">{loadingMore && <Loader2 size={13} className="animate-spin" />}Load more</button>
        </div>
      )}
    </section>
  );
}
