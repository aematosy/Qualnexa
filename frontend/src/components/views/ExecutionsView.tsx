import { HOSTED } from "../../lib/platform";
import { Play } from "lucide-react";

import type { ExecutionSummary } from "../../types/execution-job";
import { formatElapsed, formatRelativeTime } from "../../lib/analytics-format";
import { describeRun, formatDuration } from "../../lib/execution-format";
import { isActive } from "../../lib/executions-api";
import { useNow } from "../dashboard/useDashboard";
import { JobStatusPill } from "../JobStatusPill";
import { EmptyState, PageHeader, RowsSkeleton, Section, StatRow } from "../ui";

const RECENT = 15;

function isToday(value: string | undefined): boolean {
  return value !== undefined && new Date(value).toDateString() === new Date().toDateString();
}

function where(job: ExecutionSummary): string {
  return [describeRun(job), job.environment, job.ci?.branch].filter(Boolean).join(" · ");
}

/** What is running now and what just finished, across every project. */
export function ExecutionsView({ jobs, loading, onOpen, onOpenHistory, onOpenProjects }: { jobs: ExecutionSummary[]; loading: boolean; onOpen: (job: ExecutionSummary) => void; onOpenHistory: () => void; onOpenProjects: () => void }) {
  const active = jobs.filter((job) => isActive(job.status));
  const finished = jobs.filter((job) => !isActive(job.status));
  const today = finished.filter((job) => isToday(job.finishedAt));
  const now = useNow(true, active.length > 0 ? 1000 : 30_000);

  return (
    <div className="qn-page">
      <PageHeader title="Executions" description="What is running now and what just finished">
        <button type="button" onClick={onOpenProjects} className="qn-btn qn-btn-primary">{HOSTED ? "See projects" : <><Play size={14} />Run tests</>}</button>
      </PageHeader>

      <StatRow stats={[
        { label: "Running", value: active.filter((job) => job.status === "RUNNING").length, tone: "running" },
        { label: "Queued", value: active.filter((job) => job.status === "QUEUED").length },
        { label: "Finished today", value: today.length },
        { label: "Failed or errored today", value: today.filter((job) => ["FAILED", "ERROR", "TIMEOUT"].includes(job.status)).length, tone: "failed" },
      ]} />

      <Section title="In progress" flush className="mb-5">
        {active.length === 0 ? <p className="px-4 py-6 text-[13px] text-[var(--text-tertiary)]">Nothing is running. Executions appear here as soon as they start.</p> : (
          <ul>
            {active.map((job) => (
              <li key={job.id} className="animate-pop-in border-b border-[var(--hairline)] last:border-0">
                <button type="button" onClick={() => onOpen(job)} className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--fill-quinary)]">
                  <JobStatusPill status={job.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{job.projectName}</span>
                    <span className="block truncate text-[12px] text-[var(--text-tertiary)]">{where(job)}{job.plannedTestCount ? ` · ${job.plannedTestCount} tests planned` : ""}</span>
                  </span>
                  <span className="font-mono text-[13px] tabular-nums">{job.status === "RUNNING" && job.startedAt ? formatElapsed(now - Date.parse(job.startedAt)) : "Waiting"}</span>
                </button>
                {job.status === "RUNNING" && <div className="qn-track" />}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Finished recently" flush actions={<button type="button" onClick={onOpenHistory} className="text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline">Full history</button>}>
        {loading && jobs.length === 0 ? <RowsSkeleton /> : finished.length === 0 ? <EmptyState icon={<Play size={24} />} title="No finished executions yet">Run a project and its result stays here.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="qn-table min-w-[720px]">
              <thead><tr><th>Project</th><th>What ran</th><th>Status</th><th className="text-right">Tests</th><th className="text-right">Duration</th><th className="text-right">Finished</th></tr></thead>
              <tbody>
                {finished.slice(0, RECENT).map((job) => (
                  <tr key={job.id} data-href onClick={() => onOpen(job)} title={job.error}>
                    <td><button type="button" className="text-left font-semibold">{job.projectName}</button></td>
                    <td className="max-w-[320px] truncate text-[var(--text-secondary)]">{where(job)}</td>
                    <td><JobStatusPill status={job.status} /></td>
                    <td className="text-right tabular-nums">{job.result ? <>{job.result.passed}<span className="text-[var(--text-quaternary)]"> of {job.result.total} passed</span></> : <span className="text-[var(--text-quaternary)]">–</span>}</td>
                    <td className="text-right tabular-nums text-[var(--text-secondary)]">{formatDuration(job.durationMs)}</td>
                    <td className="whitespace-nowrap text-right text-[var(--text-tertiary)]">{formatRelativeTime(job.finishedAt ?? job.createdAt, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
