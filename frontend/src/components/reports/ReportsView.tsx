import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Search } from "lucide-react";

import type { ExecutionBrief } from "../../types/analytics";
import type { ExecutionFailure, ExecutionJobStatus } from "../../types/execution-job";
import { compactNumber, displayTestName, formatPercent, formatRelativeTime } from "../../lib/analytics-format";
import { describeRun, formatDuration } from "../../lib/execution-format";
import { DailyStackedChart, RateMeter } from "../dashboard/charts";
import { JobStatusPill, jobStatusLabel } from "../JobStatusPill";
import { Alert, EmptyState, PageHeader, PageSkeleton, RefreshButton, Section, Segmented, StatRow } from "../ui";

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

const PERIODS: { value: 7 | 14 | 30; label: string }[] = [{ value: 7, label: "7 days" }, { value: 14, label: "14 days" }, { value: 30, label: "30 days" }];
const STATUS_FILTERS: ExecutionJobStatus[] = ["PASSED", "FAILED", "NO_RESULTS", "ERROR", "TIMEOUT", "CANCELLED"];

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
          return value > 0 ? <span key={key} className="qn-grow-x h-full" style={{ width: `${(value / tests.total) * 100}%`, background: color }} /> : null;
        })}
      </span>
      <span className="text-[11.5px] tabular-nums text-[var(--text-tertiary)]">
        <span className="font-semibold text-[var(--text-primary)]">{tests.passed}</span>/{tests.total}
        {tests.failed > 0 && <span className="text-[var(--badge-red-text)]"> · {tests.failed} failed</span>}
      </span>
    </div>
  );
}

type SortKey = "date" | "duration" | "passRate" | "tests";

function SortHeader({ label, sortKey, sort, onSort, right = false }: { label: string; sortKey: SortKey; sort: { key: SortKey; descending: boolean }; onSort: (sort: { key: SortKey; descending: boolean }) => void; right?: boolean }) {
  const active = sort.key === sortKey;
  return (
    <th className={right ? "text-right" : ""} aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}>
      <button type="button" onClick={() => onSort({ key: sortKey, descending: active ? !sort.descending : true })} className={`inline-flex items-center gap-1 hover:text-[var(--text-primary)] ${active ? "text-[var(--text-primary)]" : ""}`}>
        {label}{active && (sort.descending ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );
}

export function ReportsView({ onViewReport }: { onViewReport: (executionId: string) => void }) {
  const [days, setDays] = useState<7 | 14 | 30>(14);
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
      describeRun(execution).toLowerCase().includes(text) ||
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

  if (!data) return error ? <Alert onRetry={() => void load()}>{error}</Alert> : <PageSkeleton />;

  const { kpis } = data;
  const slowest = Math.max(1, ...data.slowestTests.map((item) => item.avgDurationMs));

  return (
    <div className="qn-page">
      <PageHeader title="Reports" description="What ran, what broke and where the time goes">
        <select value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="Project" className="qn-input max-w-[220px]">
          <option value="">All projects</option>
          {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <Segmented label="Period" value={days} onChange={setDays} options={PERIODS} />
        <RefreshButton onClick={() => void load()} loading={loading} />
      </PageHeader>

      {error && <Alert onRetry={() => void load()}>{error}</Alert>}

      <div className={`transition-opacity duration-150 ${loading ? "opacity-60" : ""}`}>
        <StatRow stats={[
          { label: "Tests that passed", value: formatPercent(kpis.testPassRate), detail: `${compactNumber(kpis.testsPassed)} passed, ${compactNumber(kpis.testsFailed)} failed`, tone: "passed" },
          { label: "Tests executed", value: compactNumber(kpis.testsExecuted), detail: `${compactNumber(kpis.testsSkipped)} skipped, in ${kpis.runs} ${kpis.runs === 1 ? "run" : "runs"}` },
          { label: "Failed runs", value: kpis.failedRuns, detail: `${formatPercent(kpis.runs === 0 ? null : kpis.failedRuns / kpis.runs)} of all runs`, tone: "failed" },
          { label: "Unstable tests", value: kpis.unstableTests, detail: "Passed and failed in the period", tone: "error" },
          { label: "Average run", value: kpis.avgDurationMs === null ? "–" : formatDuration(kpis.avgDurationMs), detail: `Last ${data.period.days} days` },
        ]} />

        <div className="mb-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Section title="Test results per day" actions={<ul className="flex flex-wrap gap-3">{TEST_SERIES.map((item) => <li key={item.key} className="flex items-center gap-1.5 text-[12px] text-[var(--text-tertiary)]"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: item.color }} />{item.label}</li>)}</ul>}>
            {kpis.testsExecuted + kpis.testsSkipped === 0 ? <div className="flex h-[230px] items-center justify-center text-[13px] text-[var(--text-tertiary)]">No test results in this period.</div> : (
              <DailyStackedChart ariaLabel="Tests per day by outcome" series={TEST_SERIES} points={data.daily.map((point) => ({ date: point.date, values: { passed: point.testsPassed, failed: point.testsFailed, skipped: point.testsSkipped }, note: `${point.runs} run${point.runs === 1 ? "" : "s"}` }))} />
            )}
          </Section>

          <Section title="By framework">
            {data.frameworks.length === 0 ? <p className="text-[13px] text-[var(--text-tertiary)]">Nothing ran in this period.</p> : (
              <ul className="space-y-3.5">
                {data.frameworks.map((item) => (
                  <li key={item.framework}>
                    <div className="flex items-baseline justify-between text-[13px]"><span className="font-medium">{item.framework}</span><span className="font-semibold tabular-nums">{formatPercent(item.testPassRate)}</span></div>
                    <RateMeter rate={item.testPassRate} width="100%" />
                    <div className="text-[12px] text-[var(--text-quaternary)]">{compactNumber(item.testsExecuted)} tests in {item.runs} {item.runs === 1 ? "run" : "runs"}</div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="mb-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Section title="Failures by cause" description="Grouped by the same message" flush>
            {data.failureClusters.length === 0 ? <EmptyState title="No failures in this selection" /> : (
              <ul>
                {data.failureClusters.map((cluster) => (
                  <li key={cluster.key} className="border-b border-[var(--hairline)] last:border-0">
                    <button type="button" onClick={() => onViewReport(cluster.lastExecutionId)} title="Open the last run with this failure" className="flex w-full items-start gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--fill-quinary)]">
                      <span className="w-8 shrink-0 text-right text-[18px] font-semibold leading-6 tabular-nums text-[var(--badge-red-text)]">{cluster.occurrences}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[12.5px]" title={cluster.sampleMessage}>{cluster.sampleMessage}</span>
                        <span className="block truncate text-[12px] text-[var(--text-tertiary)]">{cluster.testCount} {cluster.testCount === 1 ? "test" : "tests"}: {cluster.tests.map((item) => displayTestName(item.name)).join(", ")}{cluster.testCount > cluster.tests.length ? "…" : ""}</span>
                        <span className="block text-[12px] text-[var(--text-quaternary)]">{CATEGORY_LABELS[cluster.category] ?? cluster.category} · {cluster.projects.join(", ")} · {formatRelativeTime(cluster.lastSeenAt, now)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Slowest tests" description="Average time of each one" flush>
            {data.slowestTests.length === 0 ? <EmptyState title="No timings in this period" /> : (
              <ol>
                {data.slowestTests.map((item) => (
                  <li key={item.key} className="border-b border-[var(--hairline)] last:border-0">
                    <button type="button" onClick={() => onViewReport(item.lastExecutionId)} className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-[var(--fill-quinary)]">
                      <span className="flex items-baseline justify-between gap-3 text-[13px]"><span className="truncate" title={item.name}>{displayTestName(item.name)}</span><span className="shrink-0 font-semibold tabular-nums">{formatDuration(item.avgDurationMs)}</span></span>
                      <span className="mt-1.5 block h-1 overflow-hidden rounded-[2px] bg-[var(--fill-tertiary)]"><span className="qn-grow-x block h-full bg-[var(--accent-fill)]" style={{ width: `${(item.avgDurationMs / slowest) * 100}%` }} /></span>
                      <span className="mt-1 block text-[12px] text-[var(--text-quaternary)]">{item.projectName} · {item.runs} {item.runs === 1 ? "run" : "runs"} · longest {formatDuration(item.maxDurationMs)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>

        <Section title="Runs" description={`${executions.length} in this selection`} flush
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1" role="group" aria-label="Status">
                {STATUS_FILTERS.map((status) => {
                  const active = statuses.includes(status);
                  return <button key={status} type="button" aria-pressed={active} onClick={() => toggleStatus(status)} className={`h-7 rounded-chip px-2.5 text-[12.5px] transition-colors ${active ? "bg-[var(--accent-soft-surface)] font-medium text-[var(--accent-strong)]" : "text-[var(--text-tertiary)] hover:bg-[var(--fill-tertiary)] hover:text-[var(--text-primary)]"}`}>{jobStatusLabel(status)}</button>;
                })}
              </div>
              <label className="qn-input flex w-[200px] items-center gap-2"><Search size={14} className="shrink-0 text-[var(--text-quaternary)]" /><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find a run" placeholder="Find a run" className="w-full bg-transparent outline-none placeholder:text-[var(--text-quaternary)]" /></label>
            </div>
          )}>
          {executions.length === 0 ? <EmptyState title="No run matches" /> : (
            <div className="overflow-x-auto">
              <table className="qn-table min-w-[900px]">
                <thead><tr>
                  <SortHeader label="When" sortKey="date" sort={sort} onSort={setSort} />
                  <th>Project</th><th>What ran</th><th>Status</th>
                  <SortHeader label="Tests" sortKey="tests" sort={sort} onSort={setSort} />
                  <SortHeader label="Passed" sortKey="passRate" sort={sort} onSort={setSort} right />
                  <SortHeader label="Duration" sortKey="duration" sort={sort} onSort={setSort} right />
                  <th className="text-right">File</th>
                </tr></thead>
                <tbody>
                  {executions.map((execution) => (
                    <tr key={execution.id} data-href onClick={() => onViewReport(execution.id)}>
                      <td className="whitespace-nowrap"><button type="button" title={`Run ${execution.id}`}>{formatRelativeTime(execution.finishedAt ?? execution.createdAt, now)}</button></td>
                      <td><span className="font-medium">{execution.projectName}</span><div className="text-[12px] text-[var(--text-quaternary)]">{[execution.frameworks.join(", "), execution.environment].filter(Boolean).join(" · ")}</div></td>
                      <td className="max-w-[220px] truncate text-[var(--text-secondary)]" title={execution.error ?? describeRun(execution)}>{describeRun(execution)}</td>
                      <td><JobStatusPill status={execution.status} /></td>
                      <td><TestSplit tests={execution.tests} /></td>
                      <td className="text-right font-medium tabular-nums">{formatPercent(execution.testPassRate)}</td>
                      <td className="whitespace-nowrap text-right tabular-nums text-[var(--text-secondary)]">{formatDuration(execution.durationMs)}</td>
                      <td className="text-right">{execution.artifacts[0] ? <a href={`/api/executions/jobs/${execution.id}/artifacts/${execution.artifacts[0].index}/download`} onClick={(event) => event.stopPropagation()} aria-label={`Download ${execution.artifacts[0].name}`} title={`Download ${execution.artifacts[0].name}`} className="qn-btn qn-btn-ghost qn-btn-sm qn-btn-icon"><Download size={14} /></a> : <span className="text-[var(--text-quaternary)]">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
