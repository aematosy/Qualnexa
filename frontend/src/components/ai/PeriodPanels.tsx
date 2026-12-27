import { useCallback, useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

import { LEVEL_COLOR, LEVEL_LABEL, rateColor, vars } from "../../lib/analysis-style";
import { displayTestName } from "../../lib/analytics-format";
import { useRemembered } from "../../lib/remembered";
import { api } from "../../lib/session";
import { languageOf } from "../../lib/text-language";
import type { AiAnalysis, AiStatus, BriefingResult, FlakyResult, Level } from "../../types/ai";
import type { DashboardOverview, ProjectHealth } from "../../types/analytics";
import { Alert } from "../ui";
import { postJson, usePolling } from "./ai-ui";
import { Footer, Meter, Row, Working } from "./AnalysisParts";
import { PdfButton } from "./PdfButton";
import { WithCode } from "./WithCode";

const PERIODS = [7, 14, 30] as const;
type Period = (typeof PERIODS)[number];

const CAUSES: Record<FlakyResult["tests"][number]["likelyCause"], string> = {
  TIMING: "Waits",
  ORDER_DEPENDENCY: "Test order",
  SHARED_STATE: "Shared state",
  EXTERNAL_SERVICE: "External service",
  TEST_DATA: "Test data",
  ENVIRONMENT: "Environment",
  UNKNOWN: "Unknown",
};

const percentOf = (rate: number | null | undefined) => (rate === null || rate === undefined ? null : Math.round(rate * 100));
const count = (total: number, one: string) => `${total} ${one}${total === 1 ? "" : "s"}`;

/** The results of the period, by project. */
function usePeriod(days: Period) {
  const [state, setState] = useState<{ days: Period; overview?: DashboardOverview; error?: string }>({ days });
  useEffect(() => {
    let current = true;
    api<DashboardOverview>(`/api/analytics/dashboard?days=${days}&tzOffsetMinutes=${new Date().getTimezoneOffset()}`)
      .then((overview) => current && setState({ days, overview }))
      .catch((cause: unknown) => current && setState({ days, error: cause instanceof Error ? cause.message : "The projects could not be loaded." }));
    return () => { current = false; };
  }, [days]);
  return state;
}

/** The latest analysis of one project in a period, and how to ask for another. */
function useProjectAnalysis<Result>(kind: "flaky" | "briefing", projectId: string, days: Period) {
  const [analysis, setAnalysis] = useState<AiAnalysis<Result> | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => {
    void api<AiAnalysis<Result>[]>(`/api/ai/analyses/latest?kind=${kind}&subjects=${encodeURIComponent(`project:${projectId}:days:${days}`)}`)
      .then(([latest]) => { setAnalysis(latest ?? null); setNow(Date.now()); })
      .catch(() => setAnalysis((current) => current ?? null));
  }, [kind, projectId, days]);
  useEffect(load, [load]);
  usePolling(load, analysis?.status === "RUNNING");

  async function start() {
    setError(null);
    try {
      setAnalysis(await postJson<AiAnalysis<Result>>("/api/ai/analyses", { kind, projectId, days, tzOffsetMinutes: new Date().getTimezoneOffset() }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The analysis could not start.");
    }
  }

  return { analysis, now, error: error ?? (analysis?.status === "FAILED" ? analysis.error ?? "The analysis failed." : null), start };
}

function PeriodPicker({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  return (
    <div className="flex rounded-control border border-[var(--hairline-strong)] bg-[var(--fill-quaternary)] p-0.5" role="radiogroup" aria-label="Period">
      {PERIODS.map((period) => (
        <button key={period} type="button" role="radio" aria-checked={period === value} onClick={() => onChange(period)}
          className={`rounded-[7px] px-3 py-1 text-[12.5px] font-medium transition-colors ${period === value ? "bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-[var(--shadow-panel)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
          {period} days
        </button>
      ))}
    </div>
  );
}

/** The projects on the left and the chosen one on the right, like the failure analysis. */
function ByProject({ place, days, order, note, children }: { place: string; days: Period; order: (project: ProjectHealth) => number; note: (project: ProjectHealth) => { text: string; color?: string }; children: (project: ProjectHealth) => React.ReactNode }) {
  const period = usePeriod(days);
  const [chosen, setChosen] = useRemembered<string | null>(`${place}.project`, null);
  const { overview } = period;
  // The one that needs attention goes first; without runs, last.
  const projects = [...(overview?.projects ?? [])].sort((left, right) => order(left) - order(right) || right.executions - left.executions || left.projectName.localeCompare(right.projectName));
  const selected = projects.find((project) => project.projectId === chosen) ?? projects[0];
  // Another run or period changes the order, not the project on screen.
  const shown = selected?.projectId;
  useEffect(() => { if (shown && shown !== chosen) setChosen(shown); }, [shown, chosen, setChosen]);

  if (period.error) return <Alert>{period.error}</Alert>;
  if (!overview) return <div className="qn-skeleton h-40 rounded-panel" />;
  if (!selected) return <p className="qa-card qa-pad qa-text">Add a project and run it to see its quality here.</p>;

  return (
    <div className="grid gap-5 lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="panel max-h-[300px] self-start overflow-y-auto rounded-panel p-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-32px)]">
        <h3 className="px-2 pb-2 pt-1 text-[13px] font-semibold">Projects</h3>
        <ul className="space-y-1">
          {projects.map((project) => {
            const { text, color } = note(project);
            const active = project === selected;
            return (
              <li key={project.projectId}>
                <button type="button" aria-pressed={active} onClick={() => setChosen(project.projectId)} className={`w-full rounded-control px-3 py-2.5 text-left transition-colors ${active ? "bg-[var(--accent-soft-surface)] ring-1 ring-[var(--accent-soft-border)]" : "hover:bg-[var(--fill-quaternary)]"}`}>
                  <span className="block truncate text-[13.5px] font-semibold">{project.projectName}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[var(--text-tertiary)]">{color && <span className="qa-level !h-1.5 !w-1.5" style={vars({ "--dot": color })} />}<span className="truncate">{text}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section key={`${selected.projectId}:${days}`} className="min-w-0 space-y-4">{children(selected)}</section>
    </div>
  );
}

function ProjectHeader({ project, days, onDays, action, running, disabled, onStart, pdf }: { project: ProjectHealth; days: Period; onDays: (days: Period) => void; action: string; running: boolean; disabled: boolean; onStart: () => void; pdf?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 pb-1">
      <div className="min-w-0 flex-1 basis-52">
        <h2 className="truncate text-[18px] font-semibold tracking-tight">{project.projectName}</h2>
        <p className="mt-0.5 truncate text-[13px] text-[var(--text-tertiary)]">{[project.frameworks.join(", "), project.executions > 0 ? `${count(project.executions, "run")} in ${days} days` : `No runs in ${days} days`].filter(Boolean).join(" · ")}</p>
      </div>
      <PeriodPicker value={days} onChange={onDays} />
      {pdf}
      <button type="button" disabled={disabled || running} onClick={onStart} className="qn-btn qn-btn-primary"><Sparkles size={13} />{running ? "Writing" : action}</button>
    </div>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="qa-card qa-in qa-pad text-[14px] leading-[23px] text-[var(--text-secondary)]">{children}</p>;

/** Risks or recommendations: how much each one matters, what it is and its detail. */
function Points({ items }: { items: { title: string; detail: string; level: Level; meaning: string }[] }) {
  return (
    <ul className="qa-text qa-list">
      {items.map((item, index) => (
        <li key={index} className="qa-in" style={vars({ "--i": index + 1 })}>
          <span><span className="qa-level inline-block" style={vars({ "--dot": LEVEL_COLOR[item.level] })} role="img" aria-label={item.meaning} title={item.meaning} /></span>
          <span className="min-w-0"><span className="block font-semibold text-[var(--text-primary)]"><WithCode text={item.title} /></span><WithCode text={item.detail} /></span>
        </li>
      ))}
    </ul>
  );
}

function Briefing({ analysis, now, days }: { analysis: AiAnalysis<BriefingResult>; now: number; days: Period }) {
  const result = analysis.result as BriefingResult;
  const { facts, healthScore } = result;
  const passed = percentOf(facts.passRate);
  const before = percentOf(facts.previousPassRate);
  const change = passed !== null && before !== null ? passed - before : null;
  return (
    <section className="qa-card qa-in" lang={languageOf(result.summary)}>
      <div className="qa-pad">
        <h3 className="mb-2 text-[17px] font-semibold leading-[26px] tracking-tight"><WithCode text={result.headline} /></h3>
        <p className="qa-text"><WithCode text={result.summary} /></p>
      </div>
      <dl className="qa-facts" style={vars({ "--cells": 4 })}>
        <div title="From 0 to 100: tests that passed, runs that passed, technical errors and unstable tests"><dt>Health</dt><dd className="tabular-nums">{healthScore ?? "No data"}{healthScore !== null && <Meter percent={healthScore} color={rateColor(healthScore / 100)} />}</dd></div>
        <div><dt>Runs that passed</dt><dd className="tabular-nums">{passed === null ? "No data" : `${passed}% of ${facts.runs}`}</dd></div>
        <div><dt>Tests that passed</dt><dd className="tabular-nums">{facts.testPassRate === null ? "No data" : `${percentOf(facts.testPassRate)}% of ${facts.tests}`}</dd></div>
        <div><dt>Against the {days} days before</dt><dd className="tabular-nums">{change === null ? "No runs then" : change === 0 ? "The same" : `${Math.abs(change)} points ${change > 0 ? "better" : "worse"}`}</dd></div>
      </dl>
      {result.risks.length > 0 && <Row label="Risks"><Points items={result.risks.map((risk) => ({ ...risk, level: risk.severity, meaning: `${LEVEL_LABEL[risk.severity]} risk` }))} /></Row>}
      {result.recommendations.length > 0 && <Row label="What to do"><ol className="qa-text qa-list">{result.recommendations.map((item, index) => <li key={index}><span>{index + 1}</span><span className="min-w-0"><span className="block font-semibold text-[var(--text-primary)]"><WithCode text={item.title} /></span><WithCode text={item.detail} /></span></li>)}</ol></Row>}
      {result.highlights.length > 0 && <Row label="Good to know"><ul className="qa-text qa-list">{result.highlights.map((item, index) => <li key={index}><span aria-hidden>•</span><span className="min-w-0"><WithCode text={item} /></span></li>)}</ul></Row>}
      <Footer analysis={analysis} now={now} />
    </section>
  );
}

function ProjectBriefing({ project, status, days, onDays }: { project: ProjectHealth; status: AiStatus; days: Period; onDays: (days: Period) => void }) {
  const { analysis, now, error, start } = useProjectAnalysis<BriefingResult>("briefing", project.projectId, days);
  const empty = project.executions === 0;
  return (
    <>
      <ProjectHeader project={project} days={days} onDays={onDays} action={analysis?.result ? "Write again" : "Write the summary"} running={analysis?.status === "RUNNING"} disabled={!status.ready || empty} onStart={() => void start()}
        pdf={analysis?.status === "COMPLETED" && analysis.result && <PdfButton subject={{ kind: "briefing", analysis, project, days }} />} />
      {error && <Alert>{error}</Alert>}
      {analysis?.status === "RUNNING" && <Working title="Writing the summary" label="Reading the runs, the failures and the previous period" since={analysis.createdAt} />}
      {analysis?.status === "COMPLETED" && analysis.result && <Briefing analysis={analysis} now={now} days={days} />}
      {analysis === null && !error && <Empty>{empty ? `This project has no runs in the last ${days} days. Choose a longer period, or run it.` : `How ${project.projectName} is doing, what puts it at risk and what to do first, from its runs of the last ${days} days.`}</Empty>}
    </>
  );
}

export function BriefingPanel({ status }: { status: AiStatus }) {
  const [days, setDays] = useRemembered<Period>("ai.briefing.days", 7);
  return (
    <ByProject place="ai.briefing" days={days} order={(project) => project.passRate ?? 2} note={(project) => (project.passRate === null ? { text: project.executions > 0 ? "No finished runs" : "No runs" } : { text: `${percentOf(project.passRate)}% of ${count(project.executions, "run")} passed`, color: rateColor(project.passRate) })}>
      {(project) => <ProjectBriefing project={project} status={status} days={days} onDays={setDays} />}
    </ByProject>
  );
}

function FlakyTest({ test, index }: { test: FlakyResult["tests"][number]; index: number }) {
  const percent = Math.round(test.confidence * 100);
  return (
    <article className="qa-card qa-in" style={vars({ "--i": Math.min(index, 5) + 1 })}>
      <div className="qa-pad">
        <h3 className="break-words text-[15px] font-semibold leading-[22px]">{displayTestName(test.test)}</h3>
        {test.catalogTestId && <p className="mt-0.5 break-words font-mono text-[12px] leading-[18px] text-[var(--text-tertiary)]">{test.catalogTestId}</p>}
      </div>
      <dl className="qa-facts" style={vars({ "--cells": 3 })}>
        <div><dt>Cause</dt><dd>{CAUSES[test.likelyCause] ?? test.likelyCause}</dd></div>
        <div><dt>Certainty</dt><dd className="tabular-nums">{percent}%<Meter percent={percent} color={rateColor(test.confidence)} /></dd></div>
        <div><dt>Meanwhile</dt><dd>{test.quarantine ? "Set it apart" : "Keep it running"}</dd></div>
      </dl>
      <Row label="Why it changes"><p className="qa-text"><WithCode text={test.explanation} /></p></Row>
      <Row label="How to fix it"><p className="qa-text"><WithCode text={test.stabilization} /></p></Row>
    </article>
  );
}

function ProjectFlaky({ project, status, days, onDays }: { project: ProjectHealth; status: AiStatus; days: Period; onDays: (days: Period) => void }) {
  const { analysis, now, error, start } = useProjectAnalysis<FlakyResult>("flaky", project.projectId, days);
  const result = analysis?.status === "COMPLETED" ? analysis.result : undefined;
  const unstable = project.unstable.tests;
  return (
    <>
      <ProjectHeader project={project} days={days} onDays={onDays} action={result ? "Analyze again" : "Find the cause"} running={analysis?.status === "RUNNING"} disabled={!status.ready || unstable.length === 0} onStart={() => void start()}
        pdf={result && analysis && <PdfButton subject={{ kind: "flaky", analysis, project, days }} />} />
      {error && <Alert>{error}</Alert>}
      {analysis?.status === "RUNNING" && <Working title="Finding why they change" label="Comparing the runs, the messages and the code of each test" since={analysis.createdAt} />}
      {result && analysis && (
        <div className="space-y-4" lang={languageOf(result.summary)}>
          <section className="qa-card qa-in"><div className="qa-pad"><h3 className="mb-2 text-[15px] font-semibold tracking-tight">In short</h3><p className="qa-text qa-lead"><WithCode text={result.summary} /></p></div><Footer analysis={analysis} now={now} /></section>
          {result.tests.map((test, index) => <FlakyTest key={`${test.test}-${index}`} test={test} index={index} />)}
        </div>
      )}
      {!analysis && (unstable.length === 0
        ? <Empty>{project.executions === 0 ? `This project has no runs in the last ${days} days.` : `No test of this project passed and failed in the last ${days} days.`}</Empty>
        : <ul className="qa-card qa-in divide-y divide-[var(--hairline)]">{unstable.map((test) => <li key={test.key} className="flex flex-wrap items-baseline justify-between gap-x-4 px-6 py-3"><span className="min-w-0 break-words text-[14px] font-medium">{displayTestName(test.name)}</span><span className="text-[12.5px] tabular-nums text-[var(--text-tertiary)]">passed {test.passes}, failed {test.failures}</span></li>)}</ul>)}
    </>
  );
}

export function FlakyPanel({ status }: { status: AiStatus }) {
  const [days, setDays] = useRemembered<Period>("ai.flaky.days", 14);
  return (
    <ByProject place="ai.flaky" days={days} order={(project) => -project.unstable.total}
      note={(project) => (project.unstable.total > 0 ? { text: count(project.unstable.total, "unstable test"), color: LEVEL_COLOR.MEDIUM } : { text: project.executions > 0 ? "No unstable tests" : "No runs" })}>
      {(project) => <ProjectFlaky project={project} status={status} days={days} onDays={setDays} />}
    </ByProject>
  );
}
