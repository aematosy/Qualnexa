import { useState } from "react";
import { Bug, Check, ChevronDown, Copy, Database, FileCode, HelpCircle, Server, Shuffle, SlidersHorizontal, type LucideIcon } from "lucide-react";

import { displayTestName, formatRelativeTime } from "../../lib/analytics-format";
import { fixSteps } from "../../lib/fix-steps";
import type { AiAnalysis, TriageResult, Verdict } from "../../types/ai";
import { formatTokens, LevelPill, VERDICTS } from "./ai-ui";
import { DOING } from "./tool-names";
import { WithCode } from "./WithCode";
import "./analysis.css";

type Finding = TriageResult["findings"][number];

const OWNER_LABEL: Record<string, string> = { DEVELOPMENT: "Development", QA: "QA", DEVOPS: "DevOps", DATA: "Data" };

const VERDICT_ICON: Record<Verdict, LucideIcon> = {
  PRODUCT_BUG: Bug, TEST_BUG: FileCode, ENVIRONMENT: SlidersHorizontal, TEST_DATA: Database, FLAKY: Shuffle, INFRASTRUCTURE: Server, UNKNOWN: HelpCircle,
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => undefined);
  }
  return <button type="button" onClick={copy} className="qn-btn qn-btn-ghost qn-btn-sm">{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy"}</button>;
}

function Confidence({ value }: { value: number }) {
  const percent = Math.round(value * 100);
  const color = value >= 0.75 ? "var(--status-passed)" : value >= 0.45 ? "var(--status-error)" : "var(--status-failed)";
  return (
    <span className="flex shrink-0 items-center gap-2.5" title="How sure the analyst is">
      <svg viewBox="0 0 40 40" className="qa-ring" aria-hidden style={{ "--ring": color, "--value": percent } as React.CSSProperties}><circle cx="20" cy="20" r="17" /><circle cx="20" cy="20" r="17" pathLength={100} /></svg>
      <span><span className="block text-[17px] font-semibold leading-5 tabular-nums">{percent}%</span><span className="text-[12px] text-[var(--text-tertiary)]">sure</span></span>
    </span>
  );
}

function FindingCard({ finding, index, startsOpen }: { finding: Finding; index: number; startsOpen: boolean }) {
  const [open, setOpen] = useState(startsOpen);
  const style = VERDICTS[finding.verdict] ?? VERDICTS.UNKNOWN;
  const Icon = VERDICT_ICON[finding.verdict] ?? HelpCircle;
  const steps = fixSteps(finding.suggestedFix);

  return (
    <article className="qa-card qa-in" style={{ "--tone": style.dot, "--i": index + 1 } as React.CSSProperties}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3.5 px-5 py-4 text-left">
        <span className="qa-verdict"><Icon size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[14.5px] font-semibold leading-5">{displayTestName(finding.test)}</span>
          <span className="mt-0.5 block break-words text-[12.5px] text-[var(--text-tertiary)]">{style.label}{finding.catalogTestId && <> · <span className="font-mono text-[11.5px]">{finding.catalogTestId}</span></>}</span>
        </span>
        <Confidence value={finding.confidence} />
        <ChevronDown size={16} className={`shrink-0 text-[var(--text-tertiary)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          <div className="qa-split">
            <section>
              <h4 className="qa-label flex min-h-[30px] items-center">Why it failed</h4>
              <p className="text-[13.5px] leading-[22px] text-[var(--text-secondary)]"><WithCode text={finding.rootCause} /></p>
            </section>
            <section>
              <div className="mb-2 flex min-h-[30px] items-center justify-between gap-2">
                <h4 className="qa-label !mb-0">How to fix it</h4>
                <span className="flex items-center gap-1 text-[12px] text-[var(--text-tertiary)]">For {OWNER_LABEL[finding.owner] ?? finding.owner}<CopyButton text={steps.join("\n")} /></span>
              </div>
              {steps.length > 1
                ? <ol className="qa-steps">{steps.map((step, position) => <li key={position} className="qa-in" style={{ "--i": position + 3 } as React.CSSProperties}><span>{position + 1}</span><span className="min-w-0 break-words"><WithCode text={step} /></span></li>)}</ol>
                : <p className="break-words text-[13.5px] leading-[22px]"><WithCode text={steps[0] ?? ""} /></p>}
            </section>
          </div>
          {finding.evidence.length > 0 && (
            <section className="qa-proof">
              <h4 className="qa-label !mb-1">Evidence</h4>
              <ul>{finding.evidence.map((item, position) => <li key={position}>{item.replaceAll("`", "")}</li>)}</ul>
            </section>
          )}
        </>
      )}
    </article>
  );
}

/** What the analyst concluded about one run. */
export function TriageResultView({ analysis, now, actions }: { analysis: AiAnalysis<TriageResult>; now: number; actions?: React.ReactNode }) {
  const result = analysis.result as TriageResult;
  const [details, setDetails] = useState(false);
  const looked = (analysis.steps ?? []).filter((step) => step.tool !== "open_skill");
  const seconds = analysis.finishedAt ? Math.round((Date.parse(analysis.finishedAt) - Date.parse(analysis.createdAt)) / 1000) : undefined;

  return (
    <div className="space-y-4">
      <section className="qa-card qa-in">
        <div className="px-5 py-[18px]">
          <div className="mb-2 flex flex-wrap items-center gap-2.5">
            <h3 className="text-[15px] font-semibold tracking-tight">What happened</h3>
            <LevelPill level={result.risk} prefix="Risk" />
            {actions && <span className="ml-auto">{actions}</span>}
          </div>
          <p className="max-w-[78ch] text-[14.5px] leading-6 text-[var(--text-primary)]"><WithCode text={result.summary} /></p>
        </div>
        <footer className="qa-foot">
          {(analysis.skills ?? []).length > 0 && <span className="flex flex-wrap items-center gap-1.5">Skills{analysis.skills?.map((skill) => <span key={skill.id} className="qa-chip">{skill.title}</span>)}</span>}
          <button type="button" aria-expanded={details} onClick={() => setDetails(!details)} className="ml-auto inline-flex items-center gap-1 hover:text-[var(--text-primary)]">Analyzed {formatRelativeTime(analysis.finishedAt, now)}<ChevronDown size={13} className={`transition-transform ${details ? "rotate-180" : ""}`} /></button>
          {details && (
            <p className="qa-in basis-full">
              {analysis.model}{seconds !== undefined && ` · ${seconds} s`} · {formatTokens(analysis.usage)}
              {looked.length > 0 && <> · Also looked at: {[...new Set(looked.map((step) => DOING[step.tool]?.[1] ?? step.tool))].join(", ")}</>}
            </p>
          )}
        </footer>
      </section>

      {result.findings.map((finding, index) => <FindingCard key={`${finding.test}-${index}`} finding={finding} index={index} startsOpen={index === 0 || result.findings.length <= 2} />)}

      {result.nextSteps.length > 0 && (
        <section className="qa-card qa-in px-5 py-[18px]" style={{ "--i": Math.min(result.findings.length, 4) + 1 } as React.CSSProperties}>
          <h3 className="qa-label">After the fix</h3>
          <ul className="max-w-[78ch] list-disc space-y-1.5 pl-5 text-[13.5px] leading-[21px] text-[var(--text-secondary)] marker:text-[var(--text-quinary)]">{result.nextSteps.map((step, index) => <li key={index}><WithCode text={step} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}
