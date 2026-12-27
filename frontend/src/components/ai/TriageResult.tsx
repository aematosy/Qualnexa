import { useState } from "react";
import { BookOpen, ChevronDown, ListChecks, Search, Sparkles, Wrench } from "lucide-react";

import { displayTestName, formatRelativeTime } from "../../lib/analytics-format";
import type { AiAnalysis, TriageResult } from "../../types/ai";
import { ConfidenceMeter, formatTokens, LevelPill, VerdictBadge, VERDICTS } from "./ai-ui";
import { DOING } from "./tool-names";

/** The skills it used and what it looked up to conclude. */
export function HowItWorked({ analysis }: { analysis: AiAnalysis }) {
  const [open, setOpen] = useState(false);
  const steps = (analysis.steps ?? []).filter((step) => step.tool !== "open_skill");
  const skills = analysis.skills ?? [];
  if (skills.length === 0 && steps.length === 0) return null;

  return (
    <div className="mt-3 border-t border-[var(--hairline)] pt-3 text-[12px] text-[var(--text-tertiary)]">
      <div className="flex flex-wrap items-center gap-1.5">
        {skills.length > 0 && <><BookOpen size={13} className="mr-0.5" aria-hidden />Skills:{skills.map((skill) => <span key={skill.id} className="rounded-chip bg-[var(--fill-tertiary)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)]">{skill.title}</span>)}</>}
        {steps.length > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto inline-flex items-center gap-1 font-medium hover:text-[var(--text-primary)]"><Search size={12} />Looked up {steps.length} {steps.length === 1 ? "thing" : "things"}<ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} /></button>}
      </div>
      {open && <ul className="animate-fade-in mt-2 space-y-1">{steps.map((step, index) => <li key={index} className="flex items-center gap-2"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${step.ok ? "bg-[var(--status-passed)]" : "bg-[var(--status-failed)]"}`} />{DOING[step.tool]?.[1] ?? step.tool}{!step.ok && <span className="truncate">: not available</span>}</li>)}</ul>}
    </div>
  );
}

const OWNER_LABEL: Record<TriageResult["findings"][number]["owner"], string> = {
  DEVELOPMENT: "Development",
  QA: "QA",
  DEVOPS: "DevOps",
  DATA: "Data",
};

/** What the analyst concluded about one run. */
export function TriageResultView({ analysis, now }: { analysis: AiAnalysis<TriageResult>; now: number }) {
  const result = analysis.result as TriageResult;

  return (
    <div className="space-y-4">
      <div className="rounded-panel border border-[var(--hairline)] bg-[var(--surface)] p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-strong)]"><Sparkles size={14} />AI summary</span>
          <LevelPill level={result.risk} prefix="Risk" />
          <span className="ml-auto text-[11px] text-[var(--text-quaternary)]">{analysis.model} · {formatRelativeTime(analysis.finishedAt, now)} · {formatTokens(analysis.usage)}</span>
        </div>
        <p className="text-[13.5px] leading-6 text-[var(--text-primary)]">{result.summary}</p>
        <HowItWorked analysis={analysis} />
      </div>

      <div className="space-y-3">
        {result.findings.map((finding, index) => (
          <article key={`${finding.test}-${index}`} className="rounded-panel border border-[var(--hairline)] bg-[var(--surface)] p-4" style={{ borderLeft: `3px solid ${VERDICTS[finding.verdict]?.dot ?? "var(--hairline)"}` }}>
            <header className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={finding.verdict} />
              <span className="order-1 min-w-0 basis-full break-words text-[13.5px] sm:order-none sm:flex-1 sm:basis-0 sm:truncate font-semibold" title={finding.test}>{displayTestName(finding.test)}</span>
              <ConfidenceMeter value={finding.confidence} />
            </header>
            {finding.catalogTestId && <div className="mt-1 font-mono text-[10.5px] text-[var(--text-quaternary)]">{finding.catalogTestId}</div>}

            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <div>
                <div className="mb-1 text-[10.5px] font-semibold text-[var(--text-quaternary)]">Root cause</div>
                <p className="text-[12.5px] leading-5 text-[var(--text-secondary)]">{finding.rootCause}</p>
                {finding.evidence.length > 0 && (
                  <>
                    <div className="mb-1 mt-3 text-[10.5px] font-semibold text-[var(--text-quaternary)]">Evidence</div>
                    <ul className="space-y-1">
                      {finding.evidence.map((item, itemIndex) => (
                        <li key={itemIndex} className="flex gap-2 text-[12px] text-[var(--text-tertiary)]"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--text-quinary)]" /><span className="font-mono text-[11.5px]">{item}</span></li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              <div className="rounded-control border border-[var(--success-soft-border)] bg-[var(--success-soft-surface)]/60 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[var(--badge-green-text)]"><Wrench size={12} />Suggested fix</span>
                  <span className="rounded-chip bg-[var(--surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-tertiary)]">Owner: {OWNER_LABEL[finding.owner] ?? finding.owner}</span>
                </div>
                <p className="text-[12.5px] leading-5 text-[var(--text-primary)]">{finding.suggestedFix}</p>
              </div>
            </div>
          </article>
        ))}
      </div>

      {result.nextSteps.length > 0 && (
        <div className="rounded-panel border border-[var(--hairline)] bg-[var(--surface)] p-4">
          <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"><ListChecks size={14} className="text-[var(--accent-strong)]" />Next steps</div>
          <ol className="list-decimal space-y-1 pl-5 text-[12.5px] text-[var(--text-secondary)]">
            {result.nextSteps.map((step, index) => <li key={index}>{step}</li>)}
          </ol>
        </div>
      )}
    </div>
  );
}
