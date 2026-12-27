import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

import { vars } from "../../lib/analysis-style";
import { formatRelativeTime } from "../../lib/analytics-format";
import type { AiAnalysis } from "../../types/ai";
import { formatTokens } from "./ai-ui";
import { DOING } from "./tool-names";
import "./analysis.css";

/** A title on the left and its content on the right, in the same columns everywhere. */
export function Row({ label, action, children }: { label: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="qa-row">
      <div className="flex items-start justify-between gap-2 min-[720px]:block"><h4 className="qa-label">{label}</h4>{action}</div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function Meter({ percent, color }: { percent: number; color: string }) {
  return <span className="qa-meter" aria-hidden><span style={vars({ width: `${percent}%`, "--dot": color })} /></span>;
}

/** Who wrote it, when and with what. */
export function Footer({ analysis, now }: { analysis: AiAnalysis; now: number }) {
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

/** While an analysis runs: what it does and for how long. */
export function Working({ title, label, since }: { title: string; label: string; since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <section className="qa-card qa-in qa-pad" role="status">
      <div className="qa-beam" aria-hidden />
      <header className="mb-3 flex items-baseline justify-between gap-3"><h3 className="text-[15px] font-semibold tracking-tight">{title}</h3><span className="text-[12.5px] tabular-nums text-[var(--text-tertiary)]" aria-hidden>{Math.max(0, Math.round((now - Date.parse(since)) / 1000))} s</span></header>
      <ol className="qa-trail"><li><span className="qa-dot" data-now />{label}</li></ol>
    </section>
  );
}
