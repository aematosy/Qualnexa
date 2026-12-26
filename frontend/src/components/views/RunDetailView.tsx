import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Download, ExternalLink, FileChartColumn, FileText, History, Search, Sparkles, SquareTerminal } from "lucide-react";

import type { ExecutionArtifact, ExecutionJob, ExecutionTestResult, ExecutionTrigger } from "../../types/execution-job";
import type { TestHistoryTarget } from "../../types/comparison";
import { displayTestName, formatPercent } from "../../lib/analytics-format";
import { describeRun, formatBytes, formatDateTime, formatDuration } from "../../lib/execution-format";
import { isActive } from "../../lib/executions-api";
import { testKeyOf } from "../../lib/test-key";
import { JobStatusPill, TestStatusPill } from "../JobStatusPill";
import { Alert, CopyButton, EmptyState, PageSkeleton, Section } from "../ui";

const PAGE = 100;
const POLL_MS = 2000;

const TRIGGERS: Record<ExecutionTrigger, string> = { MANUAL: "Started by hand", SCHEDULED: "Scheduled", API: "Started by API", CI: "Published from CI", RETRY: "Retry" };

const OUTCOMES = [
  { status: "FAILED", label: "Failed", color: "var(--status-failed)" },
  { status: "FLAKY", label: "Flaky", color: "var(--status-error)" },
  { status: "PASSED", label: "Passed", color: "var(--status-passed)" },
  { status: "SKIPPED", label: "Skipped", color: "var(--status-cancelled)" },
] as const;

type TestFilter = "ALL" | ExecutionTestResult["status"];

/** Loads one execution and follows it while it is active. */
function useExecution(executionId: string) {
  const [job, setJob] = useState<ExecutionJob | null>(null);
  const [error, setError] = useState<{ missing: boolean; message: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/executions/jobs/${encodeURIComponent(executionId)}`);
      if (response.status === 404) return setError({ missing: true, message: "No execution has this id. It may have been removed, or the link is incomplete." });
      if (!response.ok) throw new Error("Unable to load this execution.");
      setJob((await response.json()) as ExecutionJob);
      setError(null);
    } catch (cause) {
      setError({ missing: false, message: cause instanceof Error ? cause.message : "Unable to load this execution." });
    }
  }, [executionId]);

  useEffect(() => { void load(); }, [load]);

  const active = job !== null && isActive(job.status);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, load]);

  return { job, error, reload: load };
}

function ResultBar({ job, filter, onFilter }: { job: ExecutionJob; filter: TestFilter; onFilter: (filter: TestFilter) => void }) {
  const result = job.result;
  if (!result || result.total === 0) return null;
  const counts = { PASSED: result.passed, FAILED: result.failed, SKIPPED: result.skipped, FLAKY: result.tests.filter((test) => test.status === "FLAKY").length };
  // Some reports count a flaky test as passed too: never draw it twice.
  const passed = Math.max(0, Math.min(counts.PASSED, result.total - counts.FAILED - counts.SKIPPED - counts.FLAKY));
  const shown = { ...counts, PASSED: passed };
  const ran = result.passed + result.failed;

  return (
    <div className="panel mb-5 rounded-panel px-4 py-4">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <span className="text-[30px] font-semibold leading-9 tracking-[-0.025em] tabular-nums">{ran === 0 ? "–" : formatPercent(result.passed / ran)}</span>
          <span className="ml-2 text-[13px] text-[var(--text-tertiary)]">{ran === 0 ? "no test ran" : `of the ${ran} tests that ran passed`}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {OUTCOMES.filter((outcome) => shown[outcome.status] > 0 || outcome.status !== "FLAKY").map((outcome) => (
            <button key={outcome.status} type="button" aria-pressed={filter === outcome.status} disabled={shown[outcome.status] === 0} onClick={() => onFilter(filter === outcome.status ? "ALL" : outcome.status)}
              className={`flex h-8 items-center gap-2 rounded-control border px-2.5 text-[13px] transition-colors disabled:cursor-default disabled:opacity-55 ${filter === outcome.status ? "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]" : "border-transparent enabled:hover:bg-[var(--fill-tertiary)]"}`}>
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: outcome.color }} />
              {outcome.label}<span className="font-semibold tabular-nums">{shown[outcome.status]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-[3px]" role="img" aria-label={`${counts.FAILED} failed, ${counts.PASSED} passed, ${counts.SKIPPED} skipped of ${result.total}`}>
        {OUTCOMES.map((outcome) => shown[outcome.status] > 0 && <span key={outcome.status} className="qn-grow-x" style={{ flexGrow: shown[outcome.status], minWidth: 4, background: outcome.color }} />)}
      </div>
    </div>
  );
}

function TestRow({ job, test, onOpenTestHistory }: { job: ExecutionJob; test: ExecutionTestResult; onOpenTestHistory: (target: TestHistoryTarget) => void }) {
  const [open, setOpen] = useState(false);
  const failure = job.result?.failures.find((item) => item.testId === test.id) ?? (test.status === "FAILED" ? job.result?.failures.find((item) => item.testName === test.name && item.suite === test.suite) : undefined);
  const message = failure?.message ?? test.failureMessage;
  const stacktrace = failure?.stacktrace ?? test.stacktrace;

  return (
    <li className="border-b border-[var(--hairline)] last:border-0 [contain-intrinsic-size:auto_58px] [content-visibility:auto]">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--fill-quinary)]">
        <ChevronRight size={15} className={`shrink-0 text-[var(--text-quaternary)] transition-transform duration-200 ${open ? "rotate-90" : ""}`} />
        <span className="w-[78px] shrink-0"><TestStatusPill status={test.status} /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium" title={test.name}>{displayTestName(test.name)}</span>
          <span className={`block truncate text-[12px] ${message ? "text-[var(--badge-red-text)]" : "text-[var(--text-quaternary)]"}`}>{message ? message.split("\n")[0] : test.suite}</span>
        </span>
        {test.tags.length > 0 && <span className="hidden max-w-[220px] truncate text-[12px] text-[var(--text-quaternary)] md:block">{test.tags.join(" ")}</span>}
        <span className="w-16 shrink-0 text-right text-[12.5px] tabular-nums text-[var(--text-tertiary)]">{formatDuration(test.durationMs)}</span>
      </button>

      {open && (
        <div className="animate-fade-in space-y-3 border-t border-[var(--hairline)] bg-[var(--fill-quinary)] py-3 pl-11 pr-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] text-[var(--text-tertiary)]">
            <span className="break-all">{test.suite}</span>
            {failure && <span>Category: {failure.category.toLowerCase().replaceAll("_", " ")}</span>}
            {(test.retries ?? 0) > 0 && <span>{test.retries} {test.retries === 1 ? "retry" : "retries"}</span>}
            <button type="button" onClick={() => onOpenTestHistory({ projectId: job.projectId, testKey: testKeyOf(test), name: test.name })} className="qn-btn qn-btn-secondary qn-btn-sm ml-auto"><History size={13} />History of this test</button>
          </div>

          {message && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] p-3 font-mono text-[12px] leading-5 text-[var(--badge-red-text)]">{message}</pre>}
          {stacktrace && stacktrace !== message && (
            <details>
              <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--text-secondary)]">Stack trace</summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded-control bg-[var(--code-surface)] p-3 font-mono text-[11.5px] leading-5 text-[#c9d3e0]">{stacktrace}</pre>
            </details>
          )}

          {test.steps && test.steps.length > 0 ? (
            <ol className="overflow-hidden rounded-control border border-[var(--hairline)] bg-[var(--surface)]">
              {test.steps.map((step, index) => (
                <li key={index} className="border-b border-[var(--hairline)] px-3 py-2 last:border-0">
                  <div className="flex items-start gap-3 text-[13px]">
                    <span className="min-w-0 flex-1 break-words"><span className="font-semibold">{[step.prefix, step.keyword].filter(Boolean).join(" ") || "*"}</span> {step.text}</span>
                    <span className="shrink-0 text-[12px] tabular-nums text-[var(--text-quaternary)]">{formatDuration(step.durationMs)}</span>
                    {step.status && <TestStatusPill status={step.status} />}
                  </div>
                  {step.logSegments?.map((segment, segmentIndex) => <pre key={segmentIndex} className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-control bg-[var(--code-surface)] p-3 font-mono text-[11.5px] leading-5 text-[#c9d3e0]">{segment.code ?? segment.text}</pre>)}
                </li>
              ))}
            </ol>
          ) : !message && <p className="text-[12.5px] text-[var(--text-quaternary)]">The report has no further detail for this test.</p>}
        </div>
      )}
    </li>
  );
}

function Tests({ job, filter, onFilter, onOpenTestHistory }: { job: ExecutionJob; filter: TestFilter; onFilter: (filter: TestFilter) => void; onOpenTestHistory: (target: TestHistoryTarget) => void }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);

  const tests = useMemo(() => {
    const order = { FAILED: 0, FLAKY: 1, PASSED: 2, SKIPPED: 3 };
    const text = query.trim().toLowerCase();
    return (job.result?.tests ?? [])
      .filter((test) => (filter === "ALL" || test.status === filter) && (!text || [test.name, test.suite, ...test.tags].some((value) => value.toLowerCase().includes(text))))
      .sort((left, right) => order[left.status] - order[right.status]);
  }, [job.result, filter, query]);

  if (!job.result || job.result.tests.length === 0) {
    return (
      <Section title="Tests" flush>
        <EmptyState title={isActive(job.status) ? "Tests appear when the run finishes" : "This run has no test results"}>
          {isActive(job.status) ? "Follow the log meanwhile." : job.error ?? "The report did not include individual tests."}
        </EmptyState>
      </Section>
    );
  }

  return (
    <Section title="Tests" flush description={filter === "ALL" && !query ? "Failures first" : `${tests.length} of ${job.result.tests.length} shown`}
      actions={(
        <label className="qn-input flex w-[240px] items-center gap-2">
          <Search size={14} className="shrink-0 text-[var(--text-quaternary)]" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find a test" placeholder="Find by name, suite or tag" className="w-full bg-transparent outline-none placeholder:text-[var(--text-quaternary)]" />
        </label>
      )}>
      {tests.length === 0 ? <EmptyState title="No test matches" action={<button type="button" onClick={() => { setQuery(""); onFilter("ALL"); }} className="qn-btn qn-btn-secondary">Show all tests</button>} /> : (
        <ul>{tests.slice(0, limit).map((test) => <TestRow key={test.id} job={job} test={test} onOpenTestHistory={onOpenTestHistory} />)}</ul>
      )}
      {tests.length > limit && <div className="border-t border-[var(--hairline)] p-3 text-center"><button type="button" onClick={() => setLimit(limit + PAGE)} className="qn-btn qn-btn-secondary qn-btn-sm">Show {Math.min(PAGE, tests.length - limit)} more</button></div>}
    </Section>
  );
}

/** Whether Qualnexa can open the file as a report (archives of earlier versions do not say it). */
function isReport(artifact: ExecutionArtifact): boolean {
  return /\.html?$/i.test(artifact.name) || (/\.zip$/i.test(artifact.name) && artifact.hasReport !== false);
}

function reportUrl(job: ExecutionJob, index: number): string {
  return `/api/executions/jobs/${job.id}/artifacts/${index}/view`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-3 py-1.5 text-[13px]"><dt className="text-[var(--text-quaternary)]">{label}</dt><dd className="min-w-0 break-words">{children}</dd></div>;
}

interface Props {
  executionId: string;
  /** Set when the address belongs to a project. */
  projectId?: string;
  backLabel: string;
  onBack: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenLog: (executionId: string) => void;
  onAnalyze: (executionId: string) => void;
  onOpenTestHistory: (target: TestHistoryTarget) => void;
}

/** What happened in one execution. */
export function RunDetailView({ executionId, projectId, backLabel, onBack, onOpenProject, onOpenLog, onAnalyze, onOpenTestHistory }: Props) {
  const { job, error, reload } = useExecution(executionId);
  const [filter, setFilter] = useState<TestFilter>("ALL");

  const back = <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"><ArrowLeft size={14} />{backLabel}</button>;

  if (!job) {
    if (!error) return <PageSkeleton />;
    return <div className="qn-page">{back}<Alert title={error.missing ? "Run not found" : undefined} onRetry={error.missing ? undefined : () => void reload()}>{error.message}</Alert></div>;
  }

  if (projectId && job.projectId !== projectId) {
    return <div className="qn-page">{back}<Alert title="Run not found in this project">This execution belongs to another project.</Alert></div>;
  }

  const ci = job.ci;
  const pipeline = ci?.pipelineUrl && /^https?:\/\//.test(ci.pipelineUrl) ? ci.pipelineUrl : undefined;
  const report = job.artifacts.findIndex(isReport);
  const failed = job.status === "FAILED" || job.status === "ERROR" || job.status === "TIMEOUT";

  return (
    <div className="qn-page">
      <div>
        {back}
        <header className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="qn-title"><button type="button" onClick={() => onOpenProject(job.projectId)} className="hover:text-[var(--accent-strong)]">{job.projectName}</button></h1>
              <JobStatusPill status={job.status} />
            </div>
            <p className="mt-0.5 break-words text-[13px] text-[var(--text-tertiary)]">{[describeRun(job), job.frameworks.join(", "), job.environment, formatDuration(job.durationMs), formatDateTime(job.finishedAt ?? job.startedAt)].filter((item) => item && item !== "—").join(" · ")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pipeline && <a href={pipeline} target="_blank" rel="noopener noreferrer" className="qn-btn qn-btn-secondary"><ExternalLink size={14} />Open pipeline</a>}
            {report >= 0 && <a href={reportUrl(job, report)} target="_blank" rel="noopener noreferrer" className={`qn-btn ${failed ? "qn-btn-secondary" : "qn-btn-primary"}`}><FileChartColumn size={15} />HTML report</a>}
            <button type="button" onClick={() => onOpenLog(job.id)} className="qn-btn qn-btn-secondary"><SquareTerminal size={15} />Log</button>
            {failed && <button type="button" onClick={() => onAnalyze(job.id)} className="qn-btn qn-btn-primary"><Sparkles size={14} />Analyze with AI</button>}
          </div>
        </header>
        {isActive(job.status) && <div className="qn-track mb-5 rounded-full" />}
      </div>

      {job.error && <div className="mb-5 rounded-control border border-[var(--warning-soft-border)] bg-[var(--warning-soft-surface)] px-3.5 py-2.5 text-[13px] leading-5 text-[var(--badge-orange-text)]">{job.error}</div>}
      <ResultBar job={job} filter={filter} onFilter={setFilter} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
        <Tests job={job} filter={filter} onFilter={setFilter} onOpenTestHistory={onOpenTestHistory} />

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-1">
          <Section title="Details">
            <dl>
              <Fact label="Run id"><span className="font-mono text-[12px]">{job.id.slice(0, 8)}</span> <CopyButton value={job.id} label="Copy the full run id" /></Fact>
              <Fact label="Origin">{TRIGGERS[job.trigger]}</Fact>
              {ci?.branch && <Fact label="Branch"><span className="font-mono text-[12px]">{ci.branch}</span></Fact>}
              {ci?.commit && <Fact label="Commit"><span className="font-mono text-[12px]" title={ci.commit}>{ci.commit.slice(0, 10)}</span>{ci.commitMessage && <span className="block text-[12px] text-[var(--text-tertiary)]">{ci.commitMessage}</span>}</Fact>}
              <Fact label="Environment">{job.environment ?? "Project default"}</Fact>
              <Fact label="Started">{formatDateTime(job.startedAt)}</Fact>
              <Fact label="Finished">{formatDateTime(job.finishedAt)}</Fact>
              {job.exitCode !== undefined && <Fact label="Exit code">{job.exitCode}</Fact>}
              {job.command && <Fact label="Command"><code className="font-mono text-[12px]">{job.command}</code> <CopyButton value={job.command} label="Copy the command" /></Fact>}
            </dl>
          </Section>

          <Section title="Files" flush description={job.artifacts.length > 0 ? "Produced by the framework" : undefined}>
            {job.artifacts.length === 0 ? <p className="px-4 py-4 text-[13px] text-[var(--text-tertiary)]">{job.filesExpiredAt ? `The files of this run were deleted for their age on ${formatDateTime(job.filesExpiredAt)}.` : ci ? "The pipeline sent no HTML report with these results. The publish step of Integrations sends it when it finds one." : "This run left no reports or evidence."}</p> : (
              <ul className="max-h-[420px] overflow-y-auto">
                {job.artifacts.map((artifact, index) => (
                  <li key={artifact.relativePath} className="flex items-center border-b border-[var(--hairline)] last:border-0">
                    {isReport(artifact) && <a href={reportUrl(job, index)} target="_blank" rel="noopener noreferrer" className="qn-btn qn-btn-secondary qn-btn-sm ml-4">Open</a>}
                    <a href={`/api/executions/jobs/${job.id}/artifacts/${index}/download`} title={`Download ${artifact.relativePath}`} className="group flex min-w-0 flex-1 items-center gap-2.5 px-4 py-2.5 text-[13px] transition-colors hover:bg-[var(--fill-quinary)]">
                      <FileText size={15} className="shrink-0 text-[var(--text-quaternary)]" />
                      <span className="min-w-0 flex-1 truncate">{artifact.name}</span>
                      <span className="text-[12px] text-[var(--text-quaternary)]">{formatBytes(artifact.sizeBytes)}</span>
                      <Download size={14} className="text-[var(--text-quaternary)] transition-colors group-hover:text-[var(--accent-strong)]" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {job.nativeReport && <p className="border-t border-[var(--hairline)] px-4 py-3 text-[12px] text-[var(--text-tertiary)]">{job.nativeReport.framework} report on this machine: <span className="break-all font-mono text-[11.5px]">{job.nativeReport.featurePath ?? job.nativeReport.reportPath}</span></p>}
          </Section>
        </div>
      </div>
    </div>
  );
}
