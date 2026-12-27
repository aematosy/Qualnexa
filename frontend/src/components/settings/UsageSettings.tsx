import { useCallback, useEffect, useState } from "react";

import { formatBytes } from "../../lib/execution-format";
import { api } from "../../lib/session";
import { Alert, RowsSkeleton, Section } from "../ui";

interface Usage {
  usage: { projects: number; computers: number; runs: number; runsNow: number; storageBytes: number };
  /** Null: this space has none. */
  limits: { projects: number; computers: number; runsPerMonth: number; runsAtOnce: number; storageBytes: number; keepDays: number; logSize: number } | null;
}

const number = (value: number) => value.toLocaleString("en-US");

function Row({ label, help, used, limit, format = number }: { label: string; help?: string; used: number; limit?: number; format?: (value: number) => string }) {
  const share = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="grid items-center gap-x-6 gap-y-2 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_170px]">
      <div>
        <div className="text-[13px] font-medium">{label}</div>
        {help && <div className="text-[11.5px] leading-4 text-[var(--text-tertiary)]">{help}</div>}
      </div>
      {limit === undefined ? <span className="hidden sm:block" /> : (
        <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} className="h-1.5 overflow-hidden rounded-full bg-[var(--fill-tertiary)]">
          <div className="usage-bar h-full rounded-full bg-[var(--accent-strong)]" style={{ width: `${share}%` }} />
        </div>
      )}
      <div className="text-[13px] tabular-nums sm:text-right">
        <span className="font-semibold">{format(used)}</span>
        {limit !== undefined && <span className="text-[var(--text-tertiary)]"> of {format(limit)}</span>}
        {limit !== undefined && used >= limit && <span className="block text-[11.5px] font-medium text-[var(--accent-strong)]">Full</span>}
      </div>
    </div>
  );
}

/** Settings → Usage: what this space uses, and how much it may. */
export function UsageSettings() {
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api<Usage>("/api/usage"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the usage.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (error) return <Alert onRetry={() => void load()}>{error}</Alert>;
  if (!data) return <div className="panel rounded-panel"><RowsSkeleton rows={5} /></div>;

  const { usage, limits } = data;
  return (
    <div className="space-y-4">
      <Section title="Usage" description={limits ? "What your projects use, and how much they can" : "What your projects use. Your space has no limits."} flush>
        <div className="divide-y divide-[var(--hairline)]">
          <Row label="Projects" used={usage.projects} limit={limits?.projects} />
          <Row label="Computers" used={usage.computers} limit={limits?.computers} />
          <Row label="Runs this month" help="It starts again on day 1" used={usage.runs} limit={limits?.runsPerMonth} />
          <Row label="Running now" used={usage.runsNow} limit={limits?.runsAtOnce} />
          <Row label="Reports and evidence" used={usage.storageBytes} limit={limits?.storageBytes} format={formatBytes} />
        </div>
      </Section>
      {limits && (
        <p className="px-1 text-[12.5px] leading-5 text-[var(--text-tertiary)]">
          Files and logs are deleted after {limits.keepDays} days; your runs, results and metrics stay. When the storage is full, new runs keep their results without files. The log of each run keeps up to {formatBytes(limits.logSize)}.
        </p>
      )}
    </div>
  );
}
