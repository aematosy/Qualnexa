import {
  useCallback,
  useEffect,
  useState,
} from "react";

import {
  Lightbulb,
  Lock,
  Shuffle,
  Sparkles,
  TriangleAlert,
  TrendingUp,
} from "lucide-react";

import type {
  AiAnalysis,
  AiStatus,
  BriefingResult,
  FlakyResult,
} from "../../types/ai";

import type {
  DashboardOverview,
} from "../../types/analytics";

import {
  displayTestName,
} from "../../lib/analytics-format";

import {
  ConfidenceMeter,
  formatTokens,
  LevelPill,
  postJson,
  Thinking,
  usePolling,
} from "./ai-ui";

const PERIODS = [7, 14, 30] as const;
type Period = (typeof PERIODS)[number];

const CAUSES: Record<FlakyResult["tests"][number]["likelyCause"], string> = {
  TIMING: "Timing / waits",
  ORDER_DEPENDENCY: "Test order",
  SHARED_STATE: "Shared state",
  EXTERNAL_SERVICE: "External service",
  TEST_DATA: "Test data",
  ENVIRONMENT: "Environment",
  UNKNOWN: "Unknown",
};

function PeriodPicker({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  return (
    <div className="flex rounded-full border border-[var(--hairline-strong)] bg-[var(--fill-quaternary)] p-0.5" role="radiogroup" aria-label="Period">
      {PERIODS.map((period) => (
        <button key={period} type="button" role="radio" aria-checked={period === value} onClick={() => onChange(period)}
          className={`rounded-full px-3 py-1 text-[12px] font-semibold transition ${period === value ? "bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--text-tertiary)]"}`}>
          {period}d
        </button>
      ))}
    </div>
  );
}

/** Latest analysis of a period subject (`days:N`), started on demand and polled while running. */
function usePeriodAnalysis<Result>(kind: "flaky" | "briefing", days: Period) {
  const [analysis, setAnalysis] = useState<AiAnalysis<Result> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/ai/analyses/latest?kind=${kind}&subjects=days:${days}`);
    const [latest] = response.ok ? ((await response.json()) as AiAnalysis<Result>[]) : [];
    setAnalysis(latest ?? null);
  }, [kind, days]);

  useEffect(() => {
    setAnalysis(null);
    setError(null);
    void load();
  }, [load]);

  usePolling(() => void load(), analysis?.status === "RUNNING");

  async function start() {
    setError(null);
    try {
      setAnalysis(await postJson<AiAnalysis<Result>>("/api/ai/analyses", { kind, days, tzOffsetMinutes: new Date().getTimezoneOffset() }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start the analysis.");
    }
  }

  return { analysis, error, start };
}

function Header({ title, description, status, period, onPeriod, running, hasResult, onStart, label }: { title: string; description: string; status: AiStatus; period: Period; onPeriod: (period: Period) => void; running: boolean; hasResult: boolean; onStart: () => void; label: string }) {
  return (
    <div className="glass-panel flex flex-wrap items-center gap-3 rounded-[20px] border border-[var(--hairline)] p-4">
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold tracking-tight">{title}</div>
        <div className="mt-0.5 text-[12px] text-[var(--text-tertiary)]">{description}</div>
      </div>
      <PeriodPicker value={period} onChange={onPeriod} />
      <button type="button" disabled={!status.ready || running} onClick={onStart}
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-strong)] px-4 py-1.5 text-[12px] font-semibold text-white shadow-[0_2px_8px_rgba(10,132,255,0.25)] transition hover:bg-[var(--accent-strong-hover)] disabled:cursor-not-allowed disabled:opacity-40">
        <Sparkles size={13} />
        {hasResult ? `Re-${label.toLowerCase()}` : label}
      </button>
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return <div className="flex items-center gap-2 rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{text}</div>;
}

function Meta({ analysis }: { analysis: AiAnalysis<unknown> }) {
  const when = new Date(analysis.finishedAt ?? analysis.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return <span className="text-[11px] text-[var(--text-quaternary)]">{analysis.model} · {when} · {formatTokens(analysis.usage)}</span>;
}

export function FlakyPanel({ status }: { status: AiStatus }) {
  const [days, setDays] = useState<Period>(14);
  const [unstable, setUnstable] = useState<DashboardOverview["flakyTests"]>([]);
  const { analysis, error, start } = usePeriodAnalysis<FlakyResult>("flaky", days);

  useEffect(() => {
    void fetch(`/api/analytics/dashboard?days=${days}&tzOffsetMinutes=${new Date().getTimezoneOffset()}`)
      .then(async (response) => setUnstable(((await response.json()) as DashboardOverview).flakyTests ?? []))
      .catch(() => setUnstable([]));
  }, [days]);

  return (
    <div className="space-y-4">
      <Header title="Unstable tests" description="Tests that passed and failed in the same period: likely cause and how to make them deterministic." status={status} period={days} onPeriod={setDays}
        running={analysis?.status === "RUNNING"} hasResult={Boolean(analysis)} onStart={() => void start()} label="Analyze" />

      {unstable.length === 0 && !analysis && (
        <div className="flex items-center gap-3 rounded-[18px] border border-dashed border-[var(--hairline-strong)] p-6 text-[13px] text-[var(--text-quaternary)]"><Shuffle size={18} />No unstable tests in the last {days} days.</div>
      )}

      {unstable.length > 0 && !analysis && (
        <ul className="grid gap-2 md:grid-cols-2">
          {unstable.map((test) => (
            <li key={test.key} className="rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-2.5">
              <div className="truncate text-[12.5px] font-semibold">{displayTestName(test.name)}</div>
              <div className="text-[11px] text-[var(--text-tertiary)]">{test.projectName} · {test.passes} pass · {test.failures} fail</div>
            </li>
          ))}
        </ul>
      )}

      {error && <ErrorLine text={error} />}
      {analysis?.status === "RUNNING" && <Thinking label="The reliability agent is comparing each test's timeline, failure messages and source…" since={analysis.createdAt} />}
      {analysis?.status === "FAILED" && <ErrorLine text={analysis.error ?? "The analysis failed."} />}
      {analysis?.status === "COMPLETED" && analysis.result && (
        <div className="space-y-3">
          <div className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
            <div className="mb-1.5 flex items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-strong)]"><Sparkles size={14} />Summary</span><Meta analysis={analysis} /></div>
            <p className="text-[13.5px] leading-6">{analysis.result.summary}</p>
          </div>
          {analysis.result.tests.map((test, index) => (
            <article key={`${test.test}-${index}`} className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
              <header className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#fbb315]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#9a6700] dark:text-[#f2cc60]">{CAUSES[test.likelyCause] ?? test.likelyCause}</span>
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{displayTestName(test.test)}</span>
                {test.quarantine && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft-surface)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--badge-red-text)]"><Lock size={11} />Quarantine</span>}
                <ConfidenceMeter value={test.confidence} />
              </header>
              <p className="mt-2 text-[12.5px] leading-5 text-[var(--text-secondary)]">{test.explanation}</p>
              <div className="mt-2 rounded-[12px] border border-[var(--success-soft-border)] bg-[var(--success-soft-surface)]/60 px-3 py-2 text-[12.5px] leading-5"><span className="font-semibold text-[var(--badge-green-text)]">Stabilize: </span>{test.stabilization}</div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function HealthRing({ score }: { score: number | null }) {
  const size = 120;
  const stroke = 12;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const color = score === null ? "var(--text-quinary)" : score >= 85 ? "var(--status-passed)" : score >= 65 ? "var(--status-error)" : "var(--status-failed)";

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`Health score ${score ?? "unknown"} of 100`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--fill-secondary)" strokeWidth={stroke} />
        {score !== null && (
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${(score / 100) * circumference} ${circumference}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[28px] font-semibold tabular-nums tracking-tight">{score ?? "—"}</span>
        <span className="text-[10px] uppercase tracking-[0.12em] text-[var(--text-quaternary)]">health</span>
      </div>
    </div>
  );
}

export function BriefingPanel({ status }: { status: AiStatus }) {
  const [days, setDays] = useState<Period>(7);
  const { analysis, error, start } = usePeriodAnalysis<BriefingResult>("briefing", days);
  const result = analysis?.status === "COMPLETED" ? analysis.result : undefined;

  return (
    <div className="space-y-4">
      <Header title="Quality briefing" description="An executive summary of the period with risks and recommendations, written from real results." status={status} period={days} onPeriod={setDays}
        running={analysis?.status === "RUNNING"} hasResult={Boolean(analysis)} onStart={() => void start()} label="Generate" />

      {error && <ErrorLine text={error} />}
      {analysis?.status === "RUNNING" && <Thinking label="The analyst agent is reviewing pass rates, projects, failure clusters and unstable tests…" since={analysis.createdAt} />}
      {analysis?.status === "FAILED" && <ErrorLine text={analysis.error ?? "The briefing failed."} />}
      {!analysis && !error && (
        <div className="rounded-[18px] border border-dashed border-[var(--hairline-strong)] p-6 text-[12.5px] text-[var(--text-tertiary)]">Generate a briefing for the last {days} days: health score from real rates, the headline for a release manager, highlights, risks and recommendations.</div>
      )}

      {result && analysis && (
        <div className="space-y-4">
          <div className="glass-panel flex flex-wrap items-center gap-6 rounded-[22px] border border-[var(--hairline)] p-5">
            <HealthRing score={result.healthScore} />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-strong)]"><Sparkles size={14} />Last {days} days</span>
                <Meta analysis={analysis} />
              </div>
              <h3 className="text-[18px] font-semibold leading-7 tracking-tight">{result.headline}</h3>
              <p className="mt-1.5 text-[13px] leading-6 text-[var(--text-secondary)]">{result.summary}</p>
              <p className="mt-2 text-[10.5px] text-[var(--text-quaternary)]">Health score computed by Qualnexa from test and execution pass rates, technical errors and unstable tests.</p>
            </div>
          </div>

          {result.highlights.length > 0 && (
            <div className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
              <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"><TrendingUp size={14} className="text-[var(--accent-strong)]" />Highlights</div>
              <ul className="space-y-1.5">{result.highlights.map((item, index) => <li key={index} className="flex gap-2 text-[12.5px] text-[var(--text-secondary)]"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-strong)]" />{item}</li>)}</ul>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
              <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"><TriangleAlert size={14} className="text-[var(--status-failed)]" />Risks</div>
              <ul className="space-y-2.5">
                {result.risks.map((risk, index) => (
                  <li key={index}>
                    <div className="flex items-center gap-2"><LevelPill level={risk.severity} prefix="" /><span className="text-[12.5px] font-semibold">{risk.title}</span></div>
                    <p className="mt-0.5 text-[12px] leading-5 text-[var(--text-tertiary)]">{risk.detail}</p>
                  </li>
                ))}
                {result.risks.length === 0 && <li className="text-[12px] text-[var(--text-quaternary)]">No notable risks.</li>}
              </ul>
            </div>
            <div className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
              <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"><Lightbulb size={14} className="text-[var(--status-passed)]" />Recommendations</div>
              <ul className="space-y-2.5">
                {result.recommendations.map((recommendation, index) => (
                  <li key={index}>
                    <div className="flex items-center gap-2"><LevelPill level={recommendation.impact} prefix="Impact" /><span className="text-[12.5px] font-semibold">{recommendation.title}</span></div>
                    <p className="mt-0.5 text-[12px] leading-5 text-[var(--text-tertiary)]">{recommendation.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
