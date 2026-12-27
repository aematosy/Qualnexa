import { useState } from "react";
import { Bug, Check, ChevronDown, Copy, Database, FileCode, HelpCircle, Server, Shuffle, SlidersHorizontal, type LucideIcon } from "lucide-react";

import { displayTestName, formatRelativeTime } from "../../lib/analytics-format";
import { fixSteps } from "../../lib/fix-steps";
import { languageOf } from "../../lib/text-language";
import type { AiAnalysis, Level, TriageResult, Verdict } from "../../types/ai";
import { formatTokens, VERDICTS } from "./ai-ui";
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

const LEVEL_COLOR = { LOW: "var(--status-passed)", MEDIUM: "var(--status-error)", HIGH: "var(--status-failed)" };
const RISK_LABEL = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };

const vars = (values: Record<string, string | number>) => values as React.CSSProperties;

function Row({ label, action, children }: { label: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="qa-row">
      <div className="flex items-start justify-between gap-2 min-[720px]:block"><h4 className="qa-label">{label}</h4>{action}</div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function RiskFact({ level }: { level: Level }) {
  return <div><dt>Risk to release</dt><dd><span className="qa-level" style={vars({ "--dot": LEVEL_COLOR[level] })} />{RISK_LABEL[level]}</dd></div>;
}

/** What to know at a glance, always in the same order. */
function Facts({ finding, risk }: { finding: Finding; risk?: Level | undefined }) {
  const style = VERDICTS[finding.verdict] ?? VERDICTS.UNKNOWN;
  const Icon = VERDICT_ICON[finding.verdict] ?? HelpCircle;
  const percent = Math.round(finding.confidence * 100);
  const color = finding.confidence >= 0.75 ? LEVEL_COLOR.LOW : finding.confidence >= 0.45 ? LEVEL_COLOR.MEDIUM : LEVEL_COLOR.HIGH;
  return (
    <dl className="qa-facts" style={vars({ "--cells": risk ? 4 : 3, "--tone": style.dot })}>
      <div><dt>Cause</dt><dd><Icon size={16} />{style.label}</dd></div>
      <div><dt>Certainty</dt><dd className="tabular-nums">{percent}%<span className="qa-meter" aria-hidden><span style={vars({ width: `${percent}%`, "--dot": color })} /></span></dd></div>
      <div><dt>Who fixes it</dt><dd>{OWNER_LABEL[finding.owner] ?? finding.owner}</dd></div>
      {risk && <RiskFact level={risk} />}
    </dl>
  );
}

function FindingRows({ finding }: { finding: Finding }) {
  const steps = fixSteps(finding.suggestedFix);
  return (
    <>
      <Row label="Why it failed"><p className="qa-text"><WithCode text={finding.rootCause} /></p></Row>
      <Row label="How to fix it" action={<span className="-my-1 block min-[720px]:-ml-2.5 min-[720px]:mt-1"><CopyButton text={steps.join("\n")} /></span>}>
        {steps.length > 1
          ? <ol className="qa-text qa-list">{steps.map((step, position) => <li key={position} className="qa-in" style={vars({ "--i": position + 2 })}><span>{position + 1}</span><span className="min-w-0"><WithCode text={step} /></span></li>)}</ol>
          : <p className="qa-text"><WithCode text={steps[0] ?? ""} /></p>}
      </Row>
      {finding.evidence.length > 0 && <Row label="Evidence">{finding.evidence.map((item, position) => <p key={position} className="qa-proof"><WithCode text={item.replaceAll("`", "")} /></p>)}</Row>}
    </>
  );
}

function TestName({ finding }: { finding: Finding }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block break-words text-[15px] font-semibold leading-[22px] text-[var(--text-primary)]">{displayTestName(finding.test)}</span>
      {finding.catalogTestId && <span className="mt-0.5 block break-words font-mono text-[12px] leading-[18px] text-[var(--text-tertiary)]">{finding.catalogTestId}</span>}
    </span>
  );
}

/** One of several failures of the run. */
function FindingCard({ finding, index }: { finding: Finding; index: number }) {
  const [open, setOpen] = useState(index === 0);
  return (
    <article className="qa-card qa-in" style={vars({ "--i": Math.min(index, 5) + 1 })}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="qa-pad flex w-full items-center gap-4 text-left">
        <TestName finding={finding} />
        <ChevronDown size={16} className={`shrink-0 text-[var(--text-tertiary)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <Facts finding={finding} />
      {open && <FindingRows finding={finding} />}
    </article>
  );
}

function AfterTheFix({ steps }: { steps: string[] }) {
  if (steps.length === 0) return null;
  return <Row label="After the fix"><ul className="qa-text qa-list">{steps.map((step, index) => <li key={index}><span aria-hidden>•</span><span className="min-w-0"><WithCode text={step} /></span></li>)}</ul></Row>;
}

function Footer({ analysis, now }: { analysis: AiAnalysis; now: number }) {
  const [details, setDetails] = useState(false);
  const looked = [...new Set((analysis.steps ?? []).filter((step) => step.tool !== "open_skill").map((step) => DOING[step.tool]?.[1] ?? step.tool))];
  const seconds = analysis.finishedAt ? Math.round((Date.parse(analysis.finishedAt) - Date.parse(analysis.createdAt)) / 1000) : undefined;
  return (
    <footer className="qa-foot">
      <span>{analysis.skills?.length ? `Skills: ${analysis.skills.map((skill) => skill.title).join(", ")}` : analysis.model}</span>
      <button type="button" aria-expanded={details} onClick={() => setDetails(!details)} className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]">Analyzed {formatRelativeTime(analysis.finishedAt, now)}{seconds !== undefined && ` in ${seconds} s`}<ChevronDown size={13} className={`transition-transform ${details ? "rotate-180" : ""}`} /></button>
      {details && <p className="qa-in basis-full">{analysis.model} · {formatTokens(analysis.usage)}{looked.length > 0 && ` · Also looked at: ${looked.join(", ")}`}</p>}
    </footer>
  );
}

/** What the analyst concluded about one run. */
export function TriageResultView({ analysis, now, actions }: { analysis: AiAnalysis<TriageResult>; now: number; actions?: React.ReactNode }) {
  const result = analysis.result as TriageResult;
  const only = result.findings.length === 1 ? result.findings[0] : undefined;
  const summary = (
    <div className="qa-pad">
      <div className="mb-2 flex min-h-[30px] items-center justify-between gap-3"><h3 className="text-[15px] font-semibold tracking-tight">What happened</h3>{actions}</div>
      <p className="qa-text qa-lead"><WithCode text={result.summary} /></p>
    </div>
  );

  // The usual case: everything about the only failure, in one piece.
  if (only) {
    return (
      <section className="qa-card qa-in" lang={languageOf(result.summary)}>
        {summary}
        <Facts finding={only} risk={result.risk} />
        <Row label="Test"><TestName finding={only} /></Row>
        <FindingRows finding={only} />
        <AfterTheFix steps={result.nextSteps} />
        <Footer analysis={analysis} now={now} />
      </section>
    );
  }

  return (
    <div className="space-y-4" lang={languageOf(result.summary)}>
      <section className="qa-card qa-in">
        {summary}
        <dl className="qa-facts" style={vars({ "--cells": 2 })}><RiskFact level={result.risk} /><div><dt>Failures explained</dt><dd className="tabular-nums">{result.findings.length}</dd></div></dl>
        <AfterTheFix steps={result.nextSteps} />
        <Footer analysis={analysis} now={now} />
      </section>
      {result.findings.map((finding, index) => <FindingCard key={`${finding.test}-${index}`} finding={finding} index={index} />)}
    </div>
  );
}
