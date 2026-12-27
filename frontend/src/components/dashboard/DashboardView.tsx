import { useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Play, Plus } from "lucide-react";

import type { DashboardOverview, DashboardPeriod, ExecutionBrief, TestInsight } from "../../types/analytics";
import type { TestHistoryTarget } from "../../types/comparison";
import { compactNumber, displayTestName, formatElapsed, formatPercent, formatRelativeTime, rateDelta, relativeDelta, type Delta } from "../../lib/analytics-format";
import { formatRoute } from "../../lib/app-route";
import { HOSTED } from "../../lib/platform";
import { describeRun, formatDuration } from "../../lib/execution-format";
import { isActive } from "../../lib/executions-api";
import { DashboardComputers } from "../ComputerTools";
import { JobStatusPill } from "../JobStatusPill";
import { PipelineArt } from "../PipelineArt";
import { Alert, PageHeader, PageSkeleton, RefreshButton, Section, Segmented, StatRow, type Stat } from "../ui";
import { DailyOutcomeChart, OutcomeDonut, OutcomeLegend, RateMeter, Sparkline, StatusStrip } from "./charts";
import { statusColor } from "./chart-colors";
import { useDashboard, useNow } from "./useDashboard";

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

const PERIODS: { value: DashboardPeriod; label: string }[] = [{ value: 7, label: "7 days" }, { value: 14, label: "14 days" }, { value: 30, label: "30 days" }];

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
  UNKNOWN: "Not classified",
};

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className="text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline">{children}</button>;
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="py-3 text-[13px] text-[var(--text-tertiary)]">{children}</p>;
}

/** `upIsGood: null` for figures that are neither better nor worse when they grow. */
function Change({ delta, upIsGood }: { delta: Delta | null; upIsGood: boolean | null }) {
  if (!delta || delta.direction === "flat") return null;
  const good = upIsGood === null ? null : (delta.direction === "up") === upIsGood;
  const Icon = delta.direction === "up" ? ArrowUpRight : ArrowDownRight;
  return (
    <span title="Compared with the previous period" className={`inline-flex items-center font-medium tabular-nums ${good === null ? "text-[var(--text-secondary)]" : good ? "text-[var(--badge-green-text)]" : "text-[var(--badge-red-text)]"}`}>
      <Icon size={13} />{delta.text}
    </span>
  );
}

function kpiStats({ kpis, previous, daily, period }: DashboardOverview): Stat[] {
  const rate = (part: (point: (typeof daily)[number]) => number) => daily.map((point) => {
    const finished = point.passed + point.failed + point.errors;
    return finished === 0 ? null : part(point) / finished;
  });
  const detail = (delta: Delta | null, upIsGood: boolean | null, text: string) => <span className="flex flex-wrap items-center gap-x-1.5"><Change delta={delta} upIsGood={upIsGood} />{text}</span>;
  const trend = (values: (number | null)[], color = "var(--accent-strong)") => <span className="mb-1.5 hidden 2xl:block"><Sparkline values={values} color={color} width={76} height={26} /></span>;

  return [
    { label: "Runs that passed", value: formatPercent(kpis.passRate), detail: detail(rateDelta(kpis.passRate, previous.passRate), true, `${kpis.passed} of ${kpis.finished} finished`), extra: trend(rate((point) => point.passed), "var(--status-passed)") },
    { label: "Tests that passed", value: formatPercent(kpis.testPassRate), detail: detail(rateDelta(kpis.testPassRate, previous.testPassRate), true, `${compactNumber(kpis.testsFailed)} failed`), extra: trend(daily.map((point) => (point.testsPassed + point.testsFailed === 0 ? null : point.testsPassed / (point.testsPassed + point.testsFailed)))) },
    { label: "Executions", value: compactNumber(kpis.executions), detail: detail(relativeDelta(kpis.executions, previous.executions), null, `${(kpis.executions / period.days).toFixed(1)} per day`), extra: trend(daily.map((point) => point.executions)) },
    { label: "Technical errors", value: kpis.errors, detail: detail(rateDelta(kpis.errorRate, previous.errorRate), false, `${formatPercent(kpis.errorRate)} of finished`), extra: trend(rate((point) => point.errors), "var(--status-error)") },
    { label: "Average duration", value: kpis.avgDurationMs === null ? "–" : formatDuration(kpis.avgDurationMs), detail: detail(relativeDelta(kpis.avgDurationMs, previous.avgDurationMs), false, "per finished run"), extra: trend(daily.map((point) => point.avgDurationMs)) },
  ];
}

function LiveRuns({ active, nav }: { active: ExecutionBrief[]; nav: DashboardNavigation }) {
  const now = useNow(active.length > 0);

  return (
    <section aria-label="Running now" className="animate-pop-in mb-5 overflow-hidden rounded-panel border border-[var(--accent-soft-border)] bg-[var(--surface)]">
      <div className="qn-track" />
      <ul className="divide-y divide-[var(--hairline)]">
        {active.map((execution) => (
          <li key={execution.id}>
            <button type="button" onClick={() => nav.onOpenExecution(execution.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--fill-quinary)]">
              <JobStatusPill status={execution.status} />
              <span className="min-w-0 flex-1 truncate text-[13px]"><span className="font-semibold">{execution.projectName}</span><span className="text-[var(--text-tertiary)]"> {[describeRun(execution), execution.environment].filter(Boolean).join(" · ")}</span></span>
              <span className="font-mono text-[13px] tabular-nums">{execution.status === "RUNNING" && execution.startedAt ? formatElapsed(now - Date.parse(execution.startedAt)) : "Waiting"}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Outcomes({ data }: { data: DashboardOverview }) {
  const { passed, failed, errors, cancelled, noResults } = data.kpis;
  const values = { passed, failed, errors, cancelled, noResults };
  const categories = data.failureCategories.slice(0, 5);
  const most = Math.max(1, ...categories.map((item) => item.count));

  return (
    <div className="mb-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Section title="Executions per day" actions={<OutcomeLegend totals={values} />}>
        {data.kpis.executions === 0 ? <div className="flex h-[220px] items-center justify-center text-[13px] text-[var(--text-tertiary)]">Nothing ran in the last {data.period.days} days.</div> : <DailyOutcomeChart daily={data.daily} />}
      </Section>

      <Section title="Why tests fail">
        <div className="grid items-center gap-5 sm:grid-cols-[132px_minmax(0,1fr)]">
          <OutcomeDonut values={values} passRate={data.kpis.passRate} size={124} />
          {categories.length === 0 ? <Quiet>No test failed in this period.</Quiet> : (
            <ul className="space-y-2.5">
              {categories.map((item, index) => (
                <li key={item.category} className="text-[12.5px]">
                  <div className="mb-1 flex justify-between gap-2"><span className="truncate text-[var(--text-secondary)]">{CATEGORY_LABELS[item.category] ?? item.category}</span><span className="font-semibold tabular-nums">{item.count}</span></div>
                  <div className="h-1.5 overflow-hidden rounded-[2px] bg-[var(--fill-tertiary)]"><div className="qn-grow-x h-full rounded-[2px] bg-[var(--status-failed)]" style={{ width: `${(item.count / most) * 100}%`, animationDelay: `${index * 40}ms` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>
    </div>
  );
}

function ProjectHealth({ data, nav, now }: { data: DashboardOverview; nav: DashboardNavigation; now: number }) {
  return (
    <Section title="Projects" flush className="mb-5" actions={<LinkButton onClick={nav.onGoToProjects}>All projects</LinkButton>}>
      {data.projects.length === 0 ? <div className="px-4"><Quiet>No projects yet.</Quiet></div> : (
        <div className="overflow-x-auto">
          <table className="qn-table min-w-[800px]">
            <thead><tr><th>Project</th><th className="text-right">Tests</th><th className="text-right">Runs</th><th>Passed</th><th>Recent runs</th><th>Last run</th><th className="text-right">Average</th></tr></thead>
            <tbody>
              {data.projects.map((project) => (
                <tr key={project.projectId} data-href onClick={() => nav.onOpenProject(project.projectId)}>
                  <td>
                    <a href={formatRoute({ view: "PROJECT", projectId: project.projectId, tab: "OVERVIEW" })} onClick={(event) => event.stopPropagation()} className="font-semibold hover:text-[var(--accent-strong)]">{project.projectName}</a>
                    <div className="text-[12px] text-[var(--text-quaternary)]">{project.frameworks.join(", ")}</div>
                  </td>
                  <td className="text-right tabular-nums">{project.catalogTests || (project.lastExecution?.tests?.total ?? 0)}</td>
                  <td className="text-right tabular-nums">{project.executions}</td>
                  <td><span className="flex items-center gap-2"><RateMeter rate={project.passRate} width={56} /><span className="font-medium tabular-nums">{formatPercent(project.passRate)}</span><span className="text-[12px]"><Change delta={rateDelta(project.passRate, project.previousPassRate)} upIsGood /></span></span></td>
                  <td><StatusStrip statuses={project.recentStatuses} /></td>
                  <td>{project.lastExecution ? <span className="flex items-center gap-2"><JobStatusPill status={project.lastExecution.status} /><span className="whitespace-nowrap text-[12px] text-[var(--text-quaternary)]">{formatRelativeTime(project.lastExecution.finishedAt ?? project.lastExecution.createdAt, now)}</span></span> : <span className="text-[12px] text-[var(--text-quaternary)]">Never run</span>}</td>
                  <td className="text-right tabular-nums text-[var(--text-secondary)]">{project.avgDurationMs === null ? "–" : formatDuration(project.avgDurationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

const ROW = "flex w-full items-start gap-3 border-b border-[var(--hairline)] px-4 py-2.5 text-left transition-colors hover:bg-[var(--fill-quinary)]";

function TestLine({ test, detail, children, nav }: { test: TestInsight; detail?: string; children: ReactNode; nav: DashboardNavigation }) {
  return (
    <li className="last:[&>button]:border-0">
      <button type="button" onClick={() => nav.onOpenTestHistory({ projectId: test.projectId, testKey: test.testKey, name: test.name })} title="Open the history of this test" className={ROW}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium" title={test.name}>{displayTestName(test.name)}</span>
          <span className="block truncate text-[12px] text-[var(--text-quaternary)]">{test.projectName} · {test.catalogTestId ?? test.suite}</span>
          {detail && <span className="block truncate text-[12px] text-[var(--badge-red-text)]" title={detail}>{detail.split("\n")[0]}</span>}
        </span>
        {children}
      </button>
    </li>
  );
}

function ProblemTests({ data, nav, now }: { data: DashboardOverview; nav: DashboardNavigation; now: number }) {
  return (
    <div className="mb-5 grid items-start gap-5 xl:grid-cols-2">
      <Section title="Tests that fail most" flush>
        {data.failingTests.length === 0 ? <div className="px-4"><Quiet>No failing tests in this period.</Quiet></div> : (
          <ul>{data.failingTests.map((test) => (
            <TestLine key={test.key} test={test} detail={test.lastFailureMessage} nav={nav}>
              <span className="shrink-0 text-right text-[12px] text-[var(--text-quaternary)]"><span className="block text-[13px] text-[var(--text-primary)]"><b className="font-semibold tabular-nums">{test.failures}</b> of {test.runs} runs</span>{formatRelativeTime(test.lastFailedAt, now)}</span>
            </TestLine>
          ))}</ul>
        )}
      </Section>

      <Section title="Tests that change their result" flush>
        {data.flakyTests.length === 0 ? <div className="px-4"><Quiet>Every test gave the same result in all its runs.</Quiet></div> : (
          <ul>{data.flakyTests.map((test) => (
            <TestLine key={test.key} test={test} nav={nav}>
              <span className="w-28 shrink-0">
                <span className="flex h-1.5 gap-[2px] overflow-hidden rounded-[2px]" aria-hidden>
                  <span className="qn-grow-x bg-[var(--status-passed)]" style={{ flexGrow: test.passes }} />
                  <span className="qn-grow-x bg-[var(--status-failed)]" style={{ flexGrow: test.failures }} />
                  <span className="qn-grow-x bg-[var(--status-error)]" style={{ flexGrow: test.flakyMarks }} />
                </span>
                <span className="mt-1 block text-right text-[12px] tabular-nums text-[var(--text-tertiary)]">{test.passes} pass, {test.failures} fail{test.flakyMarks > 0 ? `, ${test.flakyMarks} flaky` : ""}</span>
              </span>
            </TestLine>
          ))}</ul>
        )}
      </Section>
    </div>
  );
}

function Activity({ data, nav, now }: { data: DashboardOverview; nav: DashboardNavigation; now: number }) {
  const { catalog } = data;
  const coverage = catalog.tests === 0 ? null : Math.min(1, catalog.testsExercised / catalog.tests);

  return (
    <div className={`grid items-start gap-5 ${catalog.tests > 0 ? "xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
      <Section title="Latest executions" flush actions={<LinkButton onClick={nav.onGoToHistory}>Full history</LinkButton>}>
        {data.recent.length === 0 ? <div className="px-4"><Quiet>Nothing ran in this period.</Quiet></div> : (
          <ul>
            {data.recent.map((execution) => (
              <li key={execution.id} className="last:[&>button]:border-0">
                <button type="button" onClick={() => (isActive(execution.status) ? nav.onOpenExecution(execution.id) : nav.onOpenReport(execution.id))} className={ROW}>
                  <span className="mt-0.5 h-8 w-1 shrink-0 rounded-[2px]" style={{ background: statusColor(execution.status) }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2"><span className="truncate text-[13px] font-medium">{execution.projectName}</span><JobStatusPill status={execution.status} /></span>
                    <span className="block truncate text-[12px] text-[var(--text-tertiary)]">{describeRun(execution)}{execution.tests ? ` · ${execution.tests.passed} of ${execution.tests.total} passed` : execution.error ? ` · ${execution.error}` : ""}</span>
                  </span>
                  <span className="shrink-0 text-right text-[12px] tabular-nums text-[var(--text-quaternary)]"><span className="block">{formatRelativeTime(execution.finishedAt ?? execution.createdAt, now)}</span>{formatDuration(execution.durationMs)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {catalog.tests > 0 && <Section title="Your tests">
        <p className="text-[13px] leading-5 text-[var(--text-secondary)]"><b className="font-semibold tabular-nums">{compactNumber(catalog.tests)}</b> tests in <b className="font-semibold tabular-nums">{compactNumber(catalog.containers)}</b> files, from {catalog.projects} {catalog.projects === 1 ? "project" : "projects"}.</p>
        <div className="mt-3 flex items-center gap-3"><RateMeter rate={coverage} width={150} color="var(--accent-fill)" /><span className="text-[13px] font-semibold tabular-nums">{formatPercent(coverage)}</span></div>
        <p className="mt-1.5 text-[12px] text-[var(--text-quaternary)]">{compactNumber(catalog.testsExercised)} of them ran in the last {data.period.days} days.</p>
      </Section>}
    </div>
  );
}

function FirstSteps({ data, nav }: { data: DashboardOverview; nav: DashboardNavigation }) {
  const registered = data.catalog.projects > 0;
  return (
    <section className="panel mb-5 grid items-center gap-8 rounded-panel p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div>
      <h2 className="text-[22px] font-semibold tracking-[-0.02em]">{!registered ? "Start with a project" : HOSTED ? "Get your first results" : "Run your first tests"}</h2>
      <p className="mt-1.5 max-w-xl text-[14px] leading-6 text-[var(--text-tertiary)]">{HOSTED ? "Connect the computer where your tests are to run them from here, or send the results of your pipelines. This page fills with them." : registered ? "Choose everything, a file, a tag or one test. This page fills with its real results." : "Point Qualnexa at a folder with tests: Cypress, Playwright, Selenium, REST Assured, Appium, Serenity, Karate, Pytest or any project with a command for them."}</p>
      {HOSTED && registered ? <a href={formatRoute({ view: "SECTION", section: "PROJECTS" })} className="qn-btn qn-btn-primary mt-4">See projects</a> : <button type="button" onClick={registered ? nav.onGoToProjects : nav.onAddProject} className="qn-btn qn-btn-primary mt-4">{registered ? <><Play size={14} />Choose tests</> : <><Plus size={15} />Add project</>}</button>}
      </div>
      <PipelineArt />
    </section>
  );
}

function verdict(rate: number | null): string {
  if (rate === null) return "Waiting for results";
  return rate >= 0.9 ? "Runs are healthy" : rate >= 0.7 ? "Some runs need attention" : "Many runs are failing";
}

export function DashboardView({ refreshKey, nav }: { refreshKey: string; nav: DashboardNavigation }) {
  const [days, setDays] = useState<DashboardPeriod>(14);
  const { data, loading, error, reload } = useDashboard(days, refreshKey);
  const now = useNow(true, 30_000);

  if (!data) return error ? <Alert onRetry={() => void reload()}>{error}</Alert> : <PageSkeleton />;

  const empty = data.kpis.executions === 0 && data.previous.executions === 0 && data.projects.every((project) => !project.lastExecution);

  return (
    <div className="qn-page">
      <PageHeader title="Dashboard" description={`${verdict(data.kpis.passRate)} · updated ${formatRelativeTime(data.generatedAt, now)}`}>
        <Segmented label="Period" value={days} onChange={setDays} options={PERIODS} />
        <RefreshButton onClick={() => void reload()} loading={loading} />
        {!HOSTED && <button type="button" onClick={nav.onGoToProjects} className="qn-btn qn-btn-primary"><Play size={14} />Run tests</button>}
      </PageHeader>

      {error && <Alert onRetry={() => void reload()}>{error}</Alert>}
      {data.active.length > 0 && <LiveRuns active={data.active} nav={nav} />}
      {empty ? <FirstSteps data={data} nav={nav} /> : (
        <>
          <StatRow stats={kpiStats(data)} />
          <Outcomes data={data} />
        </>
      )}
      {HOSTED && <DashboardComputers />}
      <ProjectHealth data={data} nav={nav} now={now} />
      {!empty && <ProblemTests data={data} nav={nav} now={now} />}
      {!empty && <Activity data={data} nav={nav} now={now} />}
    </div>
  );
}
