import { useEffect, useState } from "react";
import { Check } from "lucide-react";

import { languageOf } from "../../lib/text-language";
import type { AiAnalysis } from "../../types/ai";
import { DOING } from "./tool-names";
import { WithCode } from "./WithCode";
import "./analysis.css";

/** The analyst at work: what it already looked at and, as soon as it writes it, its conclusion. */
export function Investigation({ analysis }: { analysis: AiAnalysis }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const looked = [...new Set((analysis.steps ?? []).map((step) => (step.tool === "open_skill" ? "Skill opened" : DOING[step.tool]?.[1] ?? step.tool)))];
  const done = ["Errors, test code, history and end of the log", ...looked];

  return (
    <section className="qa-card qa-in qa-pad" role="status" aria-label="The analyst is investigating">
      <div className="qa-beam" aria-hidden />
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold tracking-tight">Finding the cause</h3>
        <span className="text-[12.5px] tabular-nums text-[var(--text-tertiary)]" aria-hidden>{Math.max(0, Math.round((now - Date.parse(analysis.createdAt)) / 1000))} s</span>
      </header>
      <ol className="qa-trail">
        {done.map((label) => <li key={label} className="qa-in"><span className="qa-dot"><Check size={12} strokeWidth={3} /></span>{label}</li>)}
        <li key={analysis.draft ? "writing" : `thinking-${done.length}`} className="qa-in"><span className="qa-dot" data-now />{analysis.draft ? "Writing the conclusion" : "Working out what happened"}</li>
      </ol>
      {analysis.draft && <p className="qa-caret qa-in mt-4 border-t border-[var(--hairline)] pt-4 qa-text qa-lead" lang={languageOf(analysis.draft)}><WithCode text={analysis.draft} /></p>}
    </section>
  );
}
