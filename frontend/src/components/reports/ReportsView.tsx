import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  ArrowDown,
  ArrowUp,
  Bug,
  ChevronRight,
  Download,
  Gauge,
  ListChecks,
  Loader2,
  RefreshCw,
  Search,
  Shuffle,
  Timer,
  TriangleAlert,
  Turtle,
  Layers,
} from "lucide-react";

import type {
  ExecutionBrief,
} from "../../types/analytics";

import type {
  ExecutionFailure,
  ExecutionJobStatus,
} from "../../types/execution-job";

import {
  JobStatusPill,
} from "../JobStatusPill";

import {
  describeSelection,
  formatDuration,
} from "../../lib/execution-format";

import {
  compactNumber,
  displayTestName,
  formatPercent,
  formatRelativeTime,
} from "../../lib/analytics-format";

import {
  DailyStackedChart,
  RateMeter,
} from "../dashboard/charts";

/** GET /api/analytics/reports */
interface ReportExecution extends ExecutionBrief {
  frameworks: string[];
  artifacts: { index: number; name: string; sizeBytes: number }[];
  testPassRate: number | null;
}

interface ReportsOverview {
  generatedAt: string;
  period: { days: number; from: string; to: string };
  projects: { id: string; name: string }[];
  kpis: {
    runs: number;
    failedRuns: number;
    testsExecuted: number;
    testsPassed: number;
    testsFailed: number;
    testsSkipped: number;
    testPassRate: number | null;
    avgDurationMs: number | null;
    unstableTests: number;
  };
  daily: { date: string; runs: number; testsPassed: number; testsFailed: number; testsSkipped: number }[];
  failureClusters: {
    key: string;
    signature: string;
    sampleMessage: string;
    category: ExecutionFailure["category"];
    occurrences: number;
    testCount: number;
    tests: { name: string; projectName: string; catalogTestId?: string }[];
    projects: string[];
    lastSeenAt: string;
    lastExecutionId: string;
  }[];
  slowestTests: { key: string; name: string; projectName: string; catalogTestId?: string; runs: number; avgDurationMs: number; maxDurationMs: number; lastExecutionId: string }[];
  frameworks: { framework: string; runs: number; testsExecuted: number; testPassRate: number | null }[];
  executions: ReportExecution[];
}

const PERIODS = [7, 14, 30] as const;
const STATUS_FILTERS: ExecutionJobStatus[] = ["PASSED", "FAILED", "ERROR", "TIMEOUT", "CANCELLED"];

const CATEGORY_LABELS: Record<string, string> = {
  ASSERTION: "Assertion", TIMEOUT: "Timeout", HTTP_ERROR: "HTTP error", NETWORK: "Network",
  ELEMENT_NOT_FOUND: "Element not found", ENVIRONMENT: "Environment", CONFIGURATION: "Configuration",
  TEST_DATA: "Test data", RUNTIME: "Runtime", BUILD: "Build", UNKNOWN: "Unknown",
};

const TEST_SERIES = [
  { key: "passed", label: "Passed", color: "var(--status-passed)" },
  { key: "failed", label: "Failed", color: "var(--status-failed)" },
  { key: "skipped", label: "Skipped", color: "var(--status-cancelled)" },
];

type SortKey = "date" | "duration" | "passRate" | "tests";

function Panel({ title, subtitle, icon, action, children, className = "" }: { title: string; subtitle?: string; icon: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`glass-panel min-w-0 rounded-[22px] border border-[var(--hairline)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.05)] ${className}`}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--fill-tertiary)] text-[var(--text-secondary)]">{icon}</span>
          <div>
            <h3 className="text-[14px] font-semibold tracking-tight">{title}</h3>
            {subtitle && <p className="text-[11.5px] text-[var(--text-quaternary)]">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Kpi({ label, value, detail, icon, accent }: { label: string; value: string; detail: React.ReactNode; icon: React.ReactNode; accent: string }) {
  return (
    <div className="glass-panel relative overflow-hidden rounded-[20px] border border-[var(--hairline)] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_10px_28px_rgba(0,0,0,0.05)]">
      <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-[0.10] blur-2xl" style={{ background: accent }} />
      <div className="mb-2 flex items-center justify-between text-[12px] font-medium text-[var(--text-secondary)]">
        {label}
        <span style={{ color: accent }}>{icon}</span>
      </div>
      <div className="text-[26px] font-semibold leading-none tracking-tight tabular-nums">{value}</div>
      <div className="mt-2 text-[11.5px] text-[var(--text-quaternary)]">{detail}</div>
    </div>
  );
}

/** Passed / failed / skipped split of one run, as a thin bar with a 2px gap. */
function TestSplit({ tests }: { tests?: { total: number; passed: number; failed: number; skipped: number } }) {
  if (!tests || tests.total === 0) {
    return <span className="text-[11.5px] text-[var(--text-quaternary)]">No results</span>;
  }

  return (
    <div className="flex items-center gap-2">
      <span className="flex h-1.5 w-20 gap-[2px] overflow-hidden rounded-full bg-[var(--fill-tertiary)]" aria-hidden>
        {[["passed", "var(--status-passed)"], ["failed", "var(--status-failed)"], ["skipped", "var(--status-cancelled)"]].map(([key, color]) => {
          const value = tests[key as "passed" | "failed" | "skipped"];
          return value > 0 ? <span key={key} className="h-full" style={{ width: `${(value / tests.total) * 100}%`, background: color }} /> : null;
        })}
      </span>
      <span className="text-[11.5px] tabular-nums text-[var(--text-tertiary)]">
        <span className="font-semibold text-[var(--text-primary)]">{tests.passed}</span>/{tests.total}
        {tests.failed > 0 && <span className="text-[var(--badge-red-text)]"> · {tests.failed} failed</span>}
      </span>
    </div>
  );
}

function SortHeader({ label, sortKey, sort, onSort, align = "left" }: { label: string; sortKey: SortKey; sort: { key: SortKey; descending: boolean }; onSort: (sort: { key: SortKey; descending: boolean }) => void; align?: "left" | "right" }) {
  const active = sort.key === sortKey;
  return (
    <th className={`px-2 pb-2 font-medium ${align === "right" ? "text-right" : ""}`}>
      <button type="button" onClick={() => onSort({ key: sortKey, descending: active ? !sort.descending : true })} className={`inline-flex items-center gap-1 uppercase tracking-[0.1em] ${active ? "text-[var(--text-primary)]" : ""}`}>
        {label}
        {active && (sort.descending ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );
}

export function ReportsView({ onViewReport }: { onViewReport: (executionId: string) => void }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(14);
  const [projectId, setProjectId] = useState("");
  const [statuses, setStatuses] = useState<ExecutionJobStatus[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "date", descending: true });
  const [data, setData] = useState<ReportsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  // Relative times are measured against when the report was computed.
  const now = data ? Date.parse(data.generatedAt) : 0;

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);

    try {
      const params = new URLSearchParams({ days: String(days), tzOffsetMinutes: String(new Date().getTimezoneOffset()) });
      if (projectId) params.set("projectId", projectId);
      if (statuses.length > 0) params.set("status", statuses.join(","));

      const response = await fetch(`/api/analytics/reports?${params.toString()}`);
      const body = (await response.json()) as ReportsOverview & { message?: string };

      if (!response.ok) {
        throw new Error(body.message ?? `Reports request failed (${response.status}).`);
      }

      if (id === requestId.current) {
        setData(body);
        setError(null);
      }
    } catch (cause) {
      if (id === requestId.current) setError(cause instanceof Error ? cause.message : "Unable to load reports.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [days, projectId, statuses]);

  useEffect(() => {
    void load();
  }, [load]);

  const executions = useMemo(() => {
    const text = query.trim().toLowerCase();
    const filtered = (data?.executions ?? []).filter((execution) =>
      !text ||
      execution.projectName.toLowerCase().includes(text) ||
      describeSelection(execution.selection).toLowerCase().includes(text) ||
      execution.id.startsWith(text) ||
      (execution.environment ?? "").toLowerCase().includes(text),
    );

    const value = (execution: ReportExecution): number => {
      switch (sort.key) {
        case "duration": return execution.durationMs ?? -1;
        case "passRate": return execution.testPassRate ?? -1;
        case "tests": return execution.tests?.total ?? -1;
        default: return Date.parse(execution.createdAt);
      }
    };

    return [...filtered].sort((left, right) => (sort.descending ? value(right) - value(left) : value(left) - value(right)));
  }, [data, query, sort]);

  function toggleStatus(status: ExecutionJobStatus) {
    setStatuses((current) => (current.includes(status) ? current.filter((item) => item !== status) : [...current, status]));
  }

  const maxSlow = Math.max(1, ...(data?.slowestTests ?? []).map((item) => item.avgDurationMs));
  const maxCluster = Math.max(1, ...(data?.failureClusters ?? []).map((item) => item.occurrences));

  return (
    <>
      <section className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-semibold tracking-tight">Reports</h2>
          <p className="mt-1 text-[13px] text-[var(--text-tertiary)]">What ran, what broke, why it broke and where the time goes.</p>
        </div>
        <button type="button" onClick={() => void load()} className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--hairline-strong)] text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)]" aria-label="Refresh">
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </button>
      </section>

      <section className="mb-6 flex flex-wrap items-center gap-2.5">
        <div className="flex rounded-full border border-[var(--hairline-strong)] bg-[var(--fill-quaternary)] p-0.5" role="radiogroup" aria-label="Period">
          {PERIODS.map((period) => (
            <button key={period} type="button" role="radio" aria-checked={period === days} onClick={() => setDays(period)}
              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition ${period === days ? "bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
              {period}d
            </button>
          ))}
        </div>

        <select value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="Project"
          className="rounded-full border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)]">
          <option value="">All projects</option>
          {(data?.projects ?? []).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>

        <div className="flex flex-wrap gap-1.5" aria-label="Status">
          {STATUS_FILTERS.map((status) => {
            const active = statuses.includes(status);
            return (
              <button key={status} type="button" aria-pressed={active} onClick={() => toggleStatus(status)}
                className={`rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition ${active ? "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]" : "border-[var(--hairline-strong)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
                {status.charAt(0) + status.slice(1).toLowerCase()}
              </button>
            );
          })}
        </div>

        <label className="ml-auto flex min-w-[220px] items-center gap-2 rounded-full border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-1.5 text-[12px]">
          <Search size={14} className="text-[var(--text-quaternary)]" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search runs: project, tag, feature, id…" className="w-full bg-transparent outline-none placeholder:text-[var(--text-quaternary)]" />
        </label>
      </section>

      {error && (
        <div className="mb-6 flex items-center justify-between rounded-[16px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]">
          <span className="flex items-center gap-2"><TriangleAlert size={15} />{error}</span>
          <button type="button" onClick={() => void load()} className="font-semibold hover:underline">Retry</button>
        </div>
      )}

      {!data ? (
        <div className="flex h-64 items-center justify-center gap-2 text-[13px] text-[var(--text-quaternary)]">{!error && <><Loader2 size={16} className="animate-spin" /> Loading reports…</>}</div>
      ) : (
        <>
          <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="Test pass rate" value={formatPercent(data.kpis.testPassRate)} icon={<Gauge size={15} />} accent="var(--status-passed)"
              detail={<>{compactNumber(data.kpis.testsPassed)} passed · {compactNumber(data.kpis.testsFailed)} failed</>} />
            <Kpi label="Tests executed" value={compactNumber(data.kpis.testsExecuted)} icon={<ListChecks size={15} />} accent="var(--accent-strong)"
              detail={<>{compactNumber(data.kpis.testsSkipped)} skipped · {data.kpis.runs} runs</>} />
            <Kpi label="Failed runs" value={String(data.kpis.failedRuns)} icon={<Bug size={15} />} accent="var(--status-failed)"
              detail={<>{formatPercent(data.kpis.runs === 0 ? null : data.kpis.failedRuns / data.kpis.runs)} of {data.kpis.runs} runs</>} />
            <Kpi label="Unstable tests" value={String(data.kpis.unstableTests)} icon={<Shuffle size={15} />} accent="var(--status-error)"
              detail="Passed and failed in the period" />
            <Kpi label="Avg run duration" value={data.kpis.avgDurationMs === null ? "—" : formatDuration(data.kpis.avgDurationMs)} icon={<Timer size={15} />} accent="#af52de"
              detail={`Last ${data.period.days} days`} />
          </section>

          <section className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Panel title="Test results per day" subtitle="Every executed test, by outcome" icon={<ListChecks size={16} />}
              action={<ul className="flex flex-wrap gap-3">{TEST_SERIES.map((item) => <li key={item.key} className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: item.color }} />{item.label}</li>)}</ul>}>
              {data.kpis.testsExecuted === 0 ? (
                <div className="flex h-[230px] items-center justify-center rounded-[16px] border border-dashed border-[var(--hairline-strong)] text-[12.5px] text-[var(--text-quaternary)]">No test results in this period.</div>
              ) : (
                <DailyStackedChart
                  ariaLabel="Tests per day by outcome"
                  series={TEST_SERIES}
                  points={data.daily.map((point) => ({
                    date: point.date,
                    values: { passed: point.testsPassed, failed: point.testsFailed, skipped: point.testsSkipped },
                    note: `${point.runs} run${point.runs === 1 ? "" : "s"}`,
                  }))}
                />
              )}
            </Panel>

            <Panel title="By framework" subtitle="Test pass rate per technology" icon={<Layers size={16} />}>
              {data.frameworks.length === 0 ? (
                <p className="text-[12px] text-[var(--text-quaternary)]">No runs in this period.</p>
              ) : (
                <ul className="space-y-3">
                  {data.frameworks.map((item) => (
                    <li key={item.framework}>
                      <div className="mb-1 flex items-center justify-between text-[12.5px]">
                        <span className="font-semibold">{item.framework}</span>
                        <span className="tabular-nums text-[var(--text-tertiary)]"><span className="font-semibold text-[var(--text-primary)]">{formatPercent(item.testPassRate)}</span> · {item.runs} runs · {compactNumber(item.testsExecuted)} tests</span>
                      </div>
                      <RateMeter rate={item.testPassRate} width={300} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </section>

          <section className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel title="Failure analysis" subtitle="Failures grouped by cause (same message pattern)" icon={<Bug size={16} />}>
              {data.failureClusters.length === 0 ? (
                <p className="rounded-[14px] border border-dashed border-[var(--hairline-strong)] px-3.5 py-4 text-[12.5px] text-[var(--text-quaternary)]">No failures in this selection.</p>
              ) : (
                <ul className="space-y-2">
                  {data.failureClusters.map((cluster) => (
                    <li key={cluster.key}>
                      <button type="button" onClick={() => onViewReport(cluster.lastExecutionId)} className="group w-full rounded-[14px] border border-[var(--hairline)] px-3.5 py-3 text-left transition hover:border-[var(--danger-soft-border)] hover:bg-[var(--fill-quaternary)]">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[var(--danger-soft-surface)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--badge-red-text)]">{CATEGORY_LABELS[cluster.category] ?? cluster.category}</span>
                              <span className="text-[11px] text-[var(--text-quaternary)]">{cluster.projects.join(", ")} · last {formatRelativeTime(cluster.lastSeenAt, now)}</span>
                            </div>
                            <p className="mt-1.5 truncate font-mono text-[12px] text-[var(--text-primary)]" title={cluster.sampleMessage}>{cluster.sampleMessage}</p>
                            <p className="mt-1 truncate text-[11.5px] text-[var(--text-tertiary)]">
                              {cluster.testCount} test{cluster.testCount === 1 ? "" : "s"}: {cluster.tests.map((item) => displayTestName(item.name)).join(" · ")}{cluster.testCount > cluster.tests.length ? " …" : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            <span className="text-[18px] font-semibold tabular-nums leading-none">{cluster.occurrences}</span>
                            <span className="text-[10.5px] text-[var(--text-quaternary)]">occurrences</span>
                            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--fill-tertiary)]"><span className="block h-full rounded-full bg-[var(--status-failed)]" style={{ width: `${(cluster.occurrences / maxCluster) * 100}%` }} /></span>
                          </div>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Slowest tests" subtitle="Average duration per test" icon={<Turtle size={16} />}>
              {data.slowestTests.length === 0 ? (
                <p className="text-[12px] text-[var(--text-quaternary)]">No timings in this period.</p>
              ) : (
                <ol className="space-y-2.5">
                  {data.slowestTests.map((item) => (
                    <li key={item.key}>
                      <button type="button" onClick={() => onViewReport(item.lastExecutionId)} className="w-full text-left">
                        <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
                          <span className="truncate font-semibold" title={item.name}>{displayTestName(item.name)}</span>
                          <span className="shrink-0 font-semibold tabular-nums">{formatDuration(item.avgDurationMs)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--fill-tertiary)]"><span className="block h-full rounded-full bg-[#af52de]" style={{ width: `${(item.avgDurationMs / maxSlow) * 100}%` }} /></span>
                          <span className="shrink-0 text-[10.5px] text-[var(--text-quaternary)]">{item.projectName} · {item.runs} run{item.runs === 1 ? "" : "s"} · max {formatDuration(item.maxDurationMs)}</span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </section>

          <Panel title="Execution reports" subtitle={`${executions.length} run${executions.length === 1 ? "" : "s"} · click a row for the full report`} icon={<ListChecks size={16} />}>
            {executions.length === 0 ? (
              <p className="text-[12.5px] text-[var(--text-quaternary)]">No runs match these filters.</p>
            ) : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-[12.5px]">
                  <thead>
                    <tr className="text-[10.5px] text-[var(--text-quaternary)]">
                      <SortHeader label="When" sortKey="date" sort={sort} onSort={setSort} />
                      <th className="px-2 pb-2 font-medium uppercase tracking-[0.1em]">Project</th>
                      <th className="px-2 pb-2 font-medium uppercase tracking-[0.1em]">What ran</th>
                      <th className="px-2 pb-2 font-medium uppercase tracking-[0.1em]">Status</th>
                      <SortHeader label="Tests" sortKey="tests" sort={sort} onSort={setSort} />
                      <SortHeader label="Pass rate" sortKey="passRate" sort={sort} onSort={setSort} />
                      <SortHeader label="Duration" sortKey="duration" sort={sort} onSort={setSort} align="right" />
                      <th className="px-2 pb-2 font-medium uppercase tracking-[0.1em]">Report</th>
                      <th className="w-6 px-2 pb-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {executions.map((execution) => (
                      <tr key={execution.id} onClick={() => onViewReport(execution.id)} className="group cursor-pointer">
                        <td className="rounded-l-[12px] border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                          <div className="font-medium">{formatRelativeTime(execution.finishedAt ?? execution.createdAt, now)}</div>
                          <div className="font-mono text-[10.5px] text-[var(--text-quaternary)]">#{execution.id.slice(0, 8)}</div>
                        </td>
                        <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                          <div className="font-semibold">{execution.projectName}</div>
                          <div className="text-[10.5px] text-[var(--text-quaternary)]">{execution.frameworks.join(", ")}{execution.environment ? ` · ${execution.environment}` : ""}</div>
                        </td>
                        <td className="max-w-[220px] truncate border-t border-[var(--hairline)] px-2 py-2.5 text-[var(--text-secondary)] group-hover:bg-[var(--fill-quaternary)]" title={execution.error ?? describeSelection(execution.selection)}>{describeSelection(execution.selection)}</td>
                        <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]"><JobStatusPill status={execution.status} /></td>
                        <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]"><TestSplit tests={execution.tests} /></td>
                        <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                          <div className="flex items-center gap-2"><RateMeter rate={execution.testPassRate} width={56} /><span className="w-10 font-semibold tabular-nums">{formatPercent(execution.testPassRate)}</span></div>
                        </td>
                        <td className="border-t border-[var(--hairline)] px-2 py-2.5 text-right tabular-nums text-[var(--text-secondary)] group-hover:bg-[var(--fill-quaternary)]">{formatDuration(execution.durationMs)}</td>
                        <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                          {execution.artifacts[0] ? (
                            <a
                              href={`/api/executions/jobs/${execution.id}/artifacts/${execution.artifacts[0].index}/download`}
                              onClick={(event) => event.stopPropagation()}
                              className="inline-flex max-w-[200px] items-center gap-1.5 truncate rounded-full border border-[var(--hairline-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent-soft-border)] hover:text-[var(--accent-strong)]"
                              title={`Download ${execution.artifacts[0].name}`}
                            >
                              <Download size={12} />
                              <span className="truncate">{execution.artifacts[0].name}</span>
                            </a>
                          ) : (
                            <span className="text-[11px] text-[var(--text-quaternary)]">—</span>
                          )}
                        </td>
                        <td className="rounded-r-[12px] border-t border-[var(--hairline)] px-2 py-2.5 text-[var(--text-quaternary)] group-hover:bg-[var(--fill-quaternary)]"><ChevronRight size={15} className="transition group-hover:translate-x-0.5" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
