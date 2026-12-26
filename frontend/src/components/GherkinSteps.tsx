import { Check, Minus, X } from "lucide-react";

import type { ExecutionStepResult, ExecutionTestResult } from "../types/execution-job";
import { displayTestName } from "../lib/analytics-format";
import { formatDuration } from "../lib/execution-format";
import { highlightStep } from "../lib/syntax-highlight";
import { CodeTokens } from "./CodeTokens";

function StepMark({ status }: { status: ExecutionStepResult["status"] }) {
  if (!status) return null;
  const Icon = status === "PASSED" ? Check : status === "SKIPPED" ? Minus : X;
  const color = status === "PASSED" ? "text-[var(--badge-green-text)]" : status === "SKIPPED" ? "text-[var(--text-quaternary)]" : "text-[var(--badge-red-text)]";
  return <><Icon size={13} strokeWidth={2.5} aria-hidden className={color} /><span className="sr-only">{status.toLowerCase()}</span></>;
}

const LINE = "grid grid-cols-[34px_minmax(0,1fr)_auto] items-start pr-3";
const MARK = "flex h-[21px] items-center justify-center";

/** The scenario as it reads in its feature file, with what each step did in the margin. */
export function GherkinSteps({ test }: { test: ExecutionTestResult }) {
  return (
    <div className="overflow-hidden rounded-control border border-[var(--hairline)] bg-[var(--fill-quaternary)] py-2.5 font-mono text-[12.5px] leading-[21px]">
      {test.tags.length > 0 && <div className={LINE}><span /><span className="break-words"><CodeTokens tokens={[{ kind: "tag", text: test.tags.join(" ") }]} /></span></div>}
      <div className={LINE}>
        <span />
        <span className="break-words"><CodeTokens tokens={[{ kind: "keyword", text: "Scenario:" }]} /> {displayTestName(test.name)}</span>
      </div>
      <ol>
        {test.steps?.map((step, index) => (
          <li key={index}>
            <div className={`${LINE} ${step.status === "FAILED" ? "bg-[var(--danger-soft-surface)]" : step.status === "SKIPPED" ? "opacity-65" : ""}`}>
              <span className={MARK}><StepMark status={step.status} /></span>
              {/* A long step continues under its text, not under the keyword. */}
              <span className="whitespace-pre-wrap pl-[6ch] -indent-[4ch] [overflow-wrap:anywhere]"><CodeTokens tokens={highlightStep(step)} /></span>
              <span className="pl-3 text-[11.5px] tabular-nums text-[var(--text-quaternary)]">{formatDuration(step.durationMs)}</span>
            </div>
            {step.logSegments?.map((segment, segmentIndex) => <pre key={segmentIndex} className="my-1.5 ml-[calc(34px+2ch)] mr-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-control bg-[var(--code-surface)] p-3 text-[11.5px] leading-5 text-[#c9d3e0]">{segment.code ?? segment.text}</pre>)}
          </li>
        ))}
      </ol>
    </div>
  );
}
