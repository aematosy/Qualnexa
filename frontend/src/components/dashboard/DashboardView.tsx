import type {
  TestHistoryTarget,
} from "../../types/comparison";

import {
  useState,
} from "react";

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bug,
  ChevronRight,
  FolderGit2,
  Gauge,
  Layers,
  ListChecks,
  Loader2,
  Minus,
  Play,
  RefreshCw,
  Shuffle,
  Tags,
  TestTube2,
  Timer,
  TriangleAlert,
  Zap,
} from "lucide-react";

import type {
  DashboardOverview,
  DashboardPeriod,
  ExecutionBrief,
  TestInsight,
} from "../../types/analytics";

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
  formatElapsed,
  formatPercent,
  formatRelativeTime,
  rateDelta,
  relativeDelta,
  type Delta,
} from "../../lib/analytics-format";

import {
  DailyOutcomeChart,
  OutcomeDonut,
  OutcomeLegend,
  RateMeter,
  Sparkline,
  StatusStrip,
} from "./charts";

import {
  statusColor,
} from "./chart-colors";

import {
  useDashboard,
  useNow,
} from "./useDashboard";

export interface DashboardNavigation {
  onAddProject: () => void;
  onGoToProjects: () => void;
  onGoToHistory: () => void;
  onOpenProject: (projectId: string) => void;
  /** Live view of an execution (logs, status). */
  onOpenExecution: (executionId: string) => void;
  /** Report of a finished execution. */
  onOpenReport: (executionId: string) => void;
  /** History of one test across executions. */
  onOpenTestHistory: (target: TestHistoryTarget) => void;
}

const PERIODS: DashboardPeriod[] = [7, 14, 30];

const CATEGORY_LABELS: Record<string, string> = {
  ASSERTION: "Assertion",
  TIMEOUT: "Timeout",
  HTTP_ERROR: "HTTP error",
  NETWORK: "Network",
  ELEMENT_NOT_FOUND: "Element not found",
  ENVIRONMENT: "Environment",
  CONFIGURATION: "Configuration",
  TEST_DATA: "Test data",
  RUNTIME: "Runtime",
  BUILD: "Build",
  UNKNOWN: "Unknown",
};

function isFinished(status: ExecutionBrief["status"]): boolean {
  return status !== "QUEUED" && status !== "RUNNING";
}

function Panel({ title, subtitle, icon, action, children, className = "" }: { title: string; subtitle?: string; icon?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`glass-panel rounded-[22px] border border-[var(--hairline)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.05)] ${className}`}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {icon && <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--fill-tertiary)] text-[var(--text-secondary)]">{icon}</span>}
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

function DeltaBadge({ delta, upIsGood, label }: { delta: Delta | null; upIsGood: boolean; label: string }) {
  if (!delta) {
    return <span className="text-[11px] text-[var(--text-quaternary)]">No previous data</span>;
  }

  const good = delta.direction === "flat" ? null : (delta.direction === "up") === upIsGood;
  const tone = good === null
    ? "text-[var(--text-tertiary)] bg-[var(--fill-tertiary)]"
    : good
      ? "text-[var(--badge-green-text)] bg-[var(--success-soft-surface)]"
      : "text-[var(--badge-red-text)] bg-[var(--danger-soft-surface)]";
  const Icon = delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : Minus;

  return (
    <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-quaternary)]">
      <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold tabular-nums ${tone}`}>
        <Icon size={12} />
        {delta.text}
      </span>
      {label}
    </span>
  );
}

function KpiTile({ label, value, detail, delta, upIsGood, trend, icon, accent }: { label: string; value: string; detail: string; delta: Delta | null; upIsGood: boolean; trend: (number | null)[]; icon: React.ReactNode; accent: string }) {
  return (
    <div className="glass-panel group relative overflow-hidden rounded-[22px] border border-[var(--hairline)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_rgba(0,0,0,0.08)]">
      <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full opacity-[0.10] blur-2xl" style={{ background: accent }} />
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">{label}</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-[9px]" style={{ color: accent, background: "var(--fill-tertiary)" }}>{icon}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="text-[30px] font-semibold leading-none tracking-tight tabular-nums">{value}</div>
        <Sparkline values={trend} color={accent} width={84} height={30} />
      </div>
      <div className="mt-2 min-h-[32px] text-[11.5px] leading-4 text-[var(--text-quaternary)]">{detail}</div>
      <div className="mt-3 border-t border-[var(--hairline)] pt-3">
        <DeltaBadge delta={delta} upIsGood={upIsGood} label="vs previous period" />
      </div>
    </div>
  );
}

function KpiRow({ data }: { data: DashboardOverview }) {
  const { kpis, previous, daily } = data;
  const dailyRate = (part: (point: (typeof daily)[number]) => number) =>
    daily.map((point) => {
      const finished = point.passed + point.failed + point.errors;
      return finished === 0 ? null : part(point) / finished;
    });

  return (
    <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <KpiTile
        label="Execution pass rate"
        value={formatPercent(kpis.passRate)}
        detail={`${kpis.passed} of ${kpis.finished} finished executions`}
        delta={rateDelta(kpis.passRate, previous.passRate)}
        upIsGood
        trend={dailyRate((point) => point.passed)}
        icon={<Gauge size={15} />}
        accent="var(--status-passed)"
      />
      <KpiTile
        label="Executions"
        value={compactNumber(kpis.executions)}
        detail={`${kpis.cancelled} cancelled · ${(kpis.executions / data.period.days).toFixed(1)} per day`}
        delta={relativeDelta(kpis.executions, previous.executions)}
        upIsGood
        trend={daily.map((point) => point.executions)}
        icon={<Play size={15} />}
        accent="var(--accent-strong)"
      />
      <KpiTile
        label="Test pass rate"
        value={formatPercent(kpis.testPassRate)}
        detail={`${compactNumber(kpis.testsPassed)} passed · ${compactNumber(kpis.testsFailed)} failed`}
        delta={rateDelta(kpis.testPassRate, previous.testPassRate)}
        upIsGood
        trend={daily.map((point) => (point.testsPassed + point.testsFailed === 0 ? null : point.testsPassed / (point.testsPassed + point.testsFailed)))}
        icon={<ListChecks size={15} />}
        accent="#30b0c7"
      />
      <KpiTile
        label="Technical errors"
        value={formatPercent(kpis.errorRate)}
        detail={`${kpis.errors} error / timeout · ${kpis.failed} failed`}
        delta={rateDelta(kpis.errorRate, previous.errorRate)}
        upIsGood={false}
        trend={dailyRate((point) => point.errors)}
        icon={<TriangleAlert size={15} />}
        accent="var(--status-error)"
      />
      <KpiTile
        label="Avg duration"
        value={kpis.avgDurationMs === null ? "—" : formatDuration(kpis.avgDurationMs)}
        detail="Per finished execution"
        delta={relativeDelta(kpis.avgDurationMs, previous.avgDurationMs)}
        upIsGood={false}
        trend={daily.map((point) => point.avgDurationMs)}
        icon={<Timer size={15} />}
        accent="#af52de"
      />
    </section>
  );
}

function LiveStrip({ active, nav }: { active: ExecutionBrief[]; nav: DashboardNavigation }) {
  const now = useNow(active.length > 0);

  if (active.length === 0) {
    return null;
  }

  return (
    <section className="mb-6 overflow-hidden rounded-[22px] border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]/60 p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="relative flex h-2.5 w-2.5">
          <span className="qn-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[var(--status-running)]" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--status-running)]" />
        </span>
        <span className="text-[13px] font-semibold">Live now</span>
        <span className="text-[12px] text-[var(--text-tertiary)]">{active.length} execution{active.length === 1 ? "" : "s"} in progress · refreshing every 5s</span>
      </div>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {active.map((execution) => (
          <button
            key={execution.id}
            type="button"
            onClick={() => nav.onOpenExecution(execution.id)}
            className="group flex items-center justify-between gap-3 rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)]/80 px-3.5 py-2.5 text-left transition hover:border-[var(--accent-soft-border)]"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-[13px] font-semibold">{execution.projectName}</span>
                <JobStatusPill status={execution.status} />
              </div>
              <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-tertiary)]">
                {describeSelection(execution.selection)}
                {execution.environment ? ` · ${execution.environment}` : ""}
                {execution.plannedTestCount !== undefined ? ` · ${execution.plannedTestCount} test${execution.plannedTestCount === 1 ? "" : "s"} planned` : ""}
              </div>
            </div>
            <div className="flex items-center gap-2 text-[12px] font-semibold tabular-nums text-[var(--accent-strong)]">
              {execution.status === "RUNNING" && execution.startedAt ? formatElapsed(now - Date.parse(execution.startedAt)) : "queued"}
              <ChevronRight size={15} className="text-[var(--text-quaternary)] transition group-hover:translate-x-0.5" />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

function TrendPanel({ data }: { data: DashboardOverview }) {
  const totals = {
    passed: data.kpis.passed,
    failed: data.kpis.failed,
    errors: data.kpis.errors,
    cancelled: data.kpis.cancelled,
  };

  return (
    <Panel
      title="Execution outcomes"
      subtitle={`Executions per day · last ${data.period.days} days`}
      icon={<Activity size={16} />}
      className="min-w-0"
      action={<OutcomeLegend totals={totals} />}
    >
      {data.kpis.executions === 0 ? (
        <div className="flex h-[220px] items-center justify-center rounded-[16px] border border-dashed border-[var(--hairline-strong)] text-[12.5px] text-[var(--text-quaternary)]">
          No executions in this period yet.
        </div>
      ) : (
        <DailyOutcomeChart daily={data.daily} />
      )}
    </Panel>
  );
}

function DistributionPanel({ data }: { data: DashboardOverview }) {
  const values = {
    passed: data.kpis.passed,
    failed: data.kpis.failed,
    errors: data.kpis.errors,
    cancelled: data.kpis.cancelled,
  };
  const donutTotal = values.passed + values.failed + values.errors + values.cancelled;
  const categoryTotal = data.failureCategories.reduce((sum, item) => sum + item.count, 0);
  const maxCategory = Math.max(1, ...data.failureCategories.map((item) => item.count));

  return (
    <Panel title="Distribution" subtitle="Outcomes and why tests fail" icon={<Layers size={16} />}>
      <div className="flex items-center gap-5">
        <OutcomeDonut values={values} passRate={data.kpis.passRate} size={132} />
        <ul className="min-w-0 flex-1 space-y-1.5">
          {([
            ["Passed", values.passed, "var(--status-passed)"],
            ["Failed", values.failed, "var(--status-failed)"],
            ["Error / timeout", values.errors, "var(--status-error)"],
            ["Cancelled", values.cancelled, "var(--status-cancelled)"],
          ] as const).map(([label, count, color]) => (
            <li key={label} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="flex items-center gap-2 text-[var(--text-tertiary)]"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />{label}</span>
              <span className="tabular-nums"><span className="font-semibold text-[var(--text-primary)]">{count}</span><span className="ml-1.5 text-[var(--text-quaternary)]">{donutTotal === 0 ? "" : formatPercent(count / donutTotal)}</span></span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5 border-t border-[var(--hairline)] pt-4">
        <div className="mb-2.5 flex items-center justify-between text-[11.5px] font-medium uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
          <span>Failure categories</span>
          <span className="tabular-nums normal-case tracking-normal">{categoryTotal} failures</span>
        </div>
        {data.failureCategories.length === 0 ? (
          <p className="text-[12px] text-[var(--text-quaternary)]">No test failures in this period.</p>
        ) : (
          <ul className="space-y-2">
            {data.failureCategories.slice(0, 5).map((item) => (
              <li key={item.category} className="grid grid-cols-[110px_minmax(0,1fr)_28px] items-center gap-2 text-[12px]">
                <span className="truncate text-[var(--text-secondary)]">{CATEGORY_LABELS[item.category] ?? item.category}</span>
                <span className="h-2 overflow-hidden rounded-full bg-[var(--fill-tertiary)]">
                  <span className="block h-full rounded-full bg-[var(--status-failed)]" style={{ width: `${(item.count / maxCategory) * 100}%`, opacity: 0.85 }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{item.count}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function ProjectHealthPanel({ data, nav, now }: { data: DashboardOverview; nav: DashboardNavigation; now: number }) {
  return (
    <Panel
      title="Project health"
      subtitle={`Stability per project · last ${data.period.days} days`}
      icon={<FolderGit2 size={16} />}
      className="mb-6"
      action={<button type="button" onClick={nav.onGoToProjects} className="text-[12px] font-semibold text-[var(--accent-strong)] hover:underline">All projects</button>}
    >
      {data.projects.length === 0 ? (
        <p className="text-[12.5px] text-[var(--text-quaternary)]">No projects registered yet.</p>
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-[12.5px]">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
                <th className="px-2 pb-2 font-medium">Project</th>
                <th className="px-2 pb-2 text-right font-medium">Tests</th>
                <th className="px-2 pb-2 text-right font-medium">Runs</th>
                <th className="px-2 pb-2 font-medium">Pass rate</th>
                <th className="px-2 pb-2 font-medium">Recent runs</th>
                <th className="px-2 pb-2 font-medium">Last run</th>
                <th className="px-2 pb-2 text-right font-medium">Avg duration</th>
                <th className="w-6 px-2 pb-2" />
              </tr>
            </thead>
            <tbody>
              {data.projects.map((project) => {
                const delta = rateDelta(project.passRate, project.previousPassRate);

                return (
                  <tr key={project.projectId} onClick={() => nav.onOpenProject(project.projectId)} className="group cursor-pointer">
                    <td className="rounded-l-[12px] border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                      <div className="font-semibold">{project.projectName}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {project.frameworks.map((framework) => (
                          <span key={framework} className="rounded-full bg-[var(--fill-tertiary)] px-1.5 py-px text-[10px] text-[var(--text-tertiary)]">{framework}</span>
                        ))}
                      </div>
                    </td>
                    <td className="border-t border-[var(--hairline)] px-2 py-2.5 text-right tabular-nums text-[var(--text-secondary)] group-hover:bg-[var(--fill-quaternary)]">{project.catalogTests}</td>
                    <td className="border-t border-[var(--hairline)] px-2 py-2.5 text-right font-semibold tabular-nums group-hover:bg-[var(--fill-quaternary)]">{project.executions}</td>
                    <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                      <div className="flex items-center gap-2">
                        <RateMeter rate={project.passRate} />
                        <span className="w-10 font-semibold tabular-nums">{formatPercent(project.passRate)}</span>
                        {delta && delta.direction !== "flat" && (
                          <span className={`text-[10.5px] font-semibold tabular-nums ${delta.direction === "up" ? "text-[var(--badge-green-text)]" : "text-[var(--badge-red-text)]"}`}>{delta.text}</span>
                        )}
                      </div>
                    </td>
                    <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]"><StatusStrip statuses={project.recentStatuses} /></td>
                    <td className="border-t border-[var(--hairline)] px-2 py-2.5 group-hover:bg-[var(--fill-quaternary)]">
                      {project.lastExecution ? (
                        <div className="flex items-center gap-2">
                          <JobStatusPill status={project.lastExecution.status} />
                          <span className="text-[11.5px] text-[var(--text-quaternary)]">{formatRelativeTime(project.lastExecution.finishedAt ?? project.lastExecution.createdAt, now)}</span>
                        </div>
                      ) : (
                        <span className="text-[11.5px] text-[var(--text-quaternary)]">Never run</span>
                      )}
                    </td>
                    <td className="border-t border-[var(--hairline)] px-2 py-2.5 text-right tabular-nums text-[var(--text-secondary)] group-hover:bg-[var(--fill-quaternary)]">{project.avgDurationMs === null ? "—" : formatDuration(project.avgDurationMs)}</td>
                    <td className="rounded-r-[12px] border-t border-[var(--hairline)] px-2 py-2.5 text-[var(--text-quaternary)] group-hover:bg-[var(--fill-quaternary)]"><ChevronRight size={15} className="transition group-hover:translate-x-0.5" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function testLocation(insight: TestInsight): string {
  return insight.catalogTestId ?? insight.suite;
}

function FailingTestsPanel({ tests, nav, now }: { tests: TestInsight[]; nav: DashboardNavigation; now: number }) {
  const max = Math.max(1, ...tests.map((test) => test.failures));

  return (
    <Panel title="Most failing tests" subtitle="Where to look first" icon={<Bug size={16} />} className="min-w-0">
      {tests.length === 0 ? (
        <EmptyHint icon={<Zap size={16} />} text="No failing tests in this period." />
      ) : (
        <ol className="space-y-1">
          {tests.map((test, index) => (
            <li key={test.key}>
              <button type="button" onClick={() => nav.onOpenTestHistory({ projectId: test.projectId, testKey: test.testKey, name: test.name })} title="Open test history" className="group grid w-full grid-cols-[22px_minmax(0,1fr)_auto] items-start gap-2.5 rounded-[12px] px-2 py-2 text-left transition hover:bg-[var(--fill-quaternary)]">
                <span className="mt-0.5 text-[11px] font-semibold tabular-nums text-[var(--text-quaternary)]">{index + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-semibold" title={test.name}>{displayTestName(test.name)}</span>
                  <span className="block truncate font-mono text-[10.5px] text-[var(--text-quaternary)]" title={testLocation(test)}>{test.projectName} · {testLocation(test)}</span>
                  {test.lastFailureMessage && <span className="mt-1 block truncate text-[11.5px] text-[var(--badge-red-text)]" title={test.lastFailureMessage}>{test.lastFailureMessage.split("\n")[0]}</span>}
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="text-[12px] tabular-nums"><span className="font-semibold">{test.failures}</span><span className="text-[var(--text-quaternary)]"> / {test.runs} runs</span></span>
                  <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--fill-tertiary)]"><span className="block h-full rounded-full bg-[var(--status-failed)]" style={{ width: `${(test.failures / max) * 100}%` }} /></span>
                  <span className="text-[10.5px] text-[var(--text-quaternary)]">
                    {test.lastFailureCategory ? `${CATEGORY_LABELS[test.lastFailureCategory] ?? test.lastFailureCategory} · ` : ""}{formatRelativeTime(test.lastFailedAt, now)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function FlakyTestsPanel({ tests, nav }: { tests: TestInsight[]; nav: DashboardNavigation }) {
  return (
    <Panel title="Unstable tests" subtitle="Passed and failed in the same period" icon={<Shuffle size={16} />} className="min-w-0">
      {tests.length === 0 ? (
        <EmptyHint icon={<Shuffle size={16} />} text="No unstable tests detected in this period." />
      ) : (
        <ul className="space-y-1">
          {tests.map((test) => {
            const total = Math.max(1, test.passes + test.failures + test.flakyMarks);

            return (
              <li key={test.key}>
                <button type="button" onClick={() => nav.onOpenTestHistory({ projectId: test.projectId, testKey: test.testKey, name: test.name })} title="Open test history" className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[12px] px-2 py-2 text-left transition hover:bg-[var(--fill-quaternary)]">
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-semibold" title={test.name}>{displayTestName(test.name)}</span>
                    <span className="block truncate font-mono text-[10.5px] text-[var(--text-quaternary)]">{test.projectName} · {testLocation(test)}</span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="flex h-2 w-24 gap-[2px] overflow-hidden rounded-full" aria-hidden>
                      <span className="h-full bg-[var(--status-passed)]" style={{ width: `${(test.passes / total) * 100}%` }} />
                      <span className="h-full bg-[var(--status-failed)]" style={{ width: `${(test.failures / total) * 100}%` }} />
                      {test.flakyMarks > 0 && <span className="h-full bg-[var(--status-error)]" style={{ width: `${(test.flakyMarks / total) * 100}%` }} />}
                    </span>
                    <span className="text-[10.5px] tabular-nums text-[var(--text-tertiary)]">
                      {test.passes} pass · {test.failures} fail{test.flakyMarks > 0 ? ` · ${test.flakyMarks} flaky` : ""}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function RecentActivityPanel({ recent, nav, now }: { recent: ExecutionBrief[]; nav: DashboardNavigation; now: number }) {
  return (
    <Panel
      title="Recent activity"
      subtitle="Latest executions"
      icon={<Activity size={16} />}
      className="min-w-0"
      action={<button type="button" onClick={nav.onGoToHistory} className="text-[12px] font-semibold text-[var(--accent-strong)] hover:underline">Full history</button>}
    >
      {recent.length === 0 ? (
        <EmptyHint icon={<Play size={16} />} text="No executions in this period." />
      ) : (
        <ul className="relative space-y-0.5">
          {recent.map((execution) => (
            <li key={execution.id}>
              <button
                type="button"
                onClick={() => (isFinished(execution.status) ? nav.onOpenReport(execution.id) : nav.onOpenExecution(execution.id))}
                className="group grid w-full grid-cols-[12px_minmax(0,1fr)_auto] items-center gap-3 rounded-[12px] px-2 py-2 text-left transition hover:bg-[var(--fill-quaternary)]"
              >
                <span className="h-2.5 w-2.5 rounded-full ring-[3px] ring-[var(--chart-surface)]" style={{ background: statusColor(execution.status) }} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[12.5px] font-semibold">{execution.projectName}</span>
                    <JobStatusPill status={execution.status} />
                  </span>
                  <span className="block truncate text-[11.5px] text-[var(--text-tertiary)]">
                    {describeSelection(execution.selection)}
                    {execution.tests ? ` · ${execution.tests.passed} passed${execution.tests.failed ? ` · ${execution.tests.failed} failed` : ""}${execution.tests.skipped ? ` · ${execution.tests.skipped} skipped` : ""}` : execution.error ? ` · ${execution.error}` : ""}
                  </span>
                </span>
                <span className="text-right text-[11px] tabular-nums text-[var(--text-quaternary)]">
                  <span className="block">{formatRelativeTime(execution.finishedAt ?? execution.createdAt, now)}</span>
                  <span className="block">{formatDuration(execution.durationMs)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CatalogPanel({ data, nav }: { data: DashboardOverview; nav: DashboardNavigation }) {
  const items = [
    { label: "Projects", value: data.catalog.projects, icon: <FolderGit2 size={15} /> },
    { label: "Containers", value: data.catalog.containers, icon: <Layers size={15} /> },
    { label: "Tests", value: data.catalog.tests, icon: <TestTube2 size={15} /> },
    { label: "Labels", value: data.catalog.labels, icon: <Tags size={15} /> },
  ];
  const coverage = data.catalog.tests === 0 ? null : Math.min(1, data.catalog.testsExercised / data.catalog.tests);

  return (
    <Panel title="Test catalog" subtitle="Discovered across all projects" icon={<TestTube2 size={16} />}>
      <div className="grid grid-cols-2 gap-2.5">
        {items.map((item) => (
          <div key={item.label} className="rounded-[14px] bg-[var(--fill-quaternary)] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-quaternary)]">{item.icon}{item.label}</div>
            <div className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight">{compactNumber(item.value)}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-[14px] border border-[var(--hairline)] px-3 py-2.5">
        <div className="flex items-center justify-between text-[11.5px] text-[var(--text-tertiary)]">
          <span>Catalog tests run in this period</span>
          <span className="tabular-nums"><span className="font-semibold text-[var(--text-primary)]">{compactNumber(data.catalog.testsExercised)}</span> / {compactNumber(data.catalog.tests)} · {formatPercent(coverage)}</span>
        </div>
        <div className="mt-2"><RateMeter rate={coverage} width={240} color="var(--accent-strong)" /></div>
        <p className="mt-2 text-[10.5px] leading-4 text-[var(--text-quaternary)]">Counts results linked to a catalog test; {compactNumber(data.kpis.testsExecuted)} test runs in total.</p>
      </div>
      <button type="button" onClick={nav.onAddProject} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] px-4 py-2 text-[12.5px] font-semibold text-[var(--accent-strong)] transition hover:brightness-105">
        <FolderGit2 size={14} />
        Add project
      </button>
    </Panel>
  );
}

function EmptyHint({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-[14px] border border-dashed border-[var(--hairline-strong)] px-3.5 py-4 text-[12.5px] text-[var(--text-quaternary)]">
      {icon}
      {text}
    </div>
  );
}

function Onboarding({ data, nav }: { data: DashboardOverview; nav: DashboardNavigation }) {
  const steps = [
    { done: data.catalog.projects > 0, title: "Register a project", text: "Point Qualnexa to a Playwright, Pytest, Karate, Serenity or custom project.", action: nav.onAddProject, actionLabel: "Add project" },
    { done: false, title: "Run its tests", text: "Pick all tests, a spec, a tag or a single test and execute it.", action: nav.onGoToProjects, actionLabel: "Open projects" },
    { done: false, title: "Watch quality evolve", text: "Pass rates, failing and unstable tests appear here from real results.", action: undefined, actionLabel: "" },
  ];

  return (
    <section className="mb-6 rounded-[22px] border border-[var(--info-panel-border)] p-6" style={{ background: "var(--info-panel-bg)" }}>
      <h3 className="text-[16px] font-semibold tracking-tight text-[var(--info-panel-text)]">No executions yet</h3>
      <p className="mt-1 text-[12.5px] text-[var(--info-panel-muted)]">This dashboard only shows real results. Three steps to fill it:</p>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="rounded-[16px] border border-[var(--hairline)] bg-[var(--surface)]/70 p-4">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--accent-strong)]">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-soft-surface)] text-[11px]">{step.done ? "✓" : index + 1}</span>
              {step.title}
            </div>
            <p className="mt-2 text-[12px] leading-5 text-[var(--text-tertiary)]">{step.text}</p>
            {step.action && !step.done && (
              <button type="button" onClick={step.action} className="mt-3 text-[12px] font-semibold text-[var(--accent-strong)] hover:underline">{step.actionLabel} →</button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Header({ days, onDays, data, loading, onRefresh, nav, now }: { days: DashboardPeriod; onDays: (days: DashboardPeriod) => void; data: DashboardOverview | null; loading: boolean; onRefresh: () => void; nav: DashboardNavigation; now: number }) {
  const health = data?.kpis.passRate ?? null;
  const tone = health === null ? "var(--text-quaternary)" : health >= 0.9 ? "var(--status-passed)" : health >= 0.7 ? "var(--status-error)" : "var(--status-failed)";
  const verdict = health === null ? "Waiting for results" : health >= 0.9 ? "Healthy" : health >= 0.7 ? "Needs attention" : "Unstable";

  return (
    <section className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-1.5 flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: tone }}>
          <span className="h-2 w-2 rounded-full" style={{ background: tone }} />
          {verdict}
        </div>
        <h2 className="text-[28px] font-semibold tracking-tight">Quality Overview</h2>
        <p className="mt-1 text-[13px] text-[var(--text-tertiary)]">
          Real results from every project and framework
          {data ? ` · updated ${formatRelativeTime(data.generatedAt, now)}` : ""}
        </p>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex rounded-full border border-[var(--hairline-strong)] bg-[var(--fill-quaternary)] p-0.5" role="radiogroup" aria-label="Period">
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              role="radio"
              aria-checked={period === days}
              onClick={() => onDays(period)}
              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition ${period === days ? "bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}
            >
              {period}d
            </button>
          ))}
        </div>
        <button type="button" onClick={onRefresh} className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--hairline-strong)] text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)]" aria-label="Refresh">
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={nav.onGoToProjects}
          className="flex items-center gap-2 rounded-full bg-[var(--accent-strong)] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_2px_8px_rgba(10,132,255,0.28)] transition hover:bg-[var(--accent-strong-hover)] active:scale-[0.97]"
        >
          <Play size={15} />
          Run tests
        </button>
      </div>
    </section>
  );
}

export function DashboardView({ refreshKey, nav }: { refreshKey: number; nav: DashboardNavigation }) {
  const [days, setDays] = useState<DashboardPeriod>(14);
  const { data, loading, error, reload } = useDashboard(days, refreshKey);
  const now = useNow(true, 30_000);

  return (
    <>
      <Header days={days} onDays={setDays} data={data} loading={loading} onRefresh={() => void reload()} nav={nav} now={now} />

      {error && (
        <div className="mb-6 flex items-center justify-between gap-3 rounded-[16px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]">
          <span className="flex items-center gap-2"><TriangleAlert size={15} />{error}</span>
          <button type="button" onClick={() => void reload()} className="font-semibold hover:underline">Retry</button>
        </div>
      )}

      {!data ? (
        <div className="flex h-64 items-center justify-center gap-2 text-[13px] text-[var(--text-quaternary)]">
          {!error && <><Loader2 size={16} className="animate-spin" /> Loading quality metrics…</>}
        </div>
      ) : (
        <>
          <LiveStrip active={data.active} nav={nav} />
          {data.kpis.executions === 0 && data.previous.executions === 0 && data.projects.every((project) => !project.lastExecution) && <Onboarding data={data} nav={nav} />}
          <KpiRow data={data} />

          <section className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <TrendPanel data={data} />
            <DistributionPanel data={data} />
          </section>

          <ProjectHealthPanel data={data} nav={nav} now={now} />

          <section className="mb-6 grid gap-6 xl:grid-cols-2">
            <FailingTestsPanel tests={data.failingTests} nav={nav} now={now} />
            <FlakyTestsPanel tests={data.flakyTests} nav={nav} />
          </section>

          <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <RecentActivityPanel recent={data.recent} nav={nav} now={now} />
            <CatalogPanel data={data} nav={nav} />
          </section>
        </>
      )}
    </>
  );
}
