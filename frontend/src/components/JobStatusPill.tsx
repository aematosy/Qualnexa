import type {
  ExecutionJobStatus,
} from "../types/execution-job";

/** Compact status pill shared by the dashboard sections. */
export function JobStatusPill({ status }: { status: ExecutionJobStatus }) {
  const tone = status === "PASSED"
    ? "text-[var(--badge-green-text)] bg-[#34c759]/10"
    : status === "FAILED"
      ? "text-[var(--badge-red-text)] bg-[#ff3b30]/10"
      : status === "ERROR" || status === "TIMEOUT"
        ? "text-[var(--badge-orange-text)] bg-[#ff9f0a]/10"
      : status === "CANCELLED"
        ? "text-[var(--text-tertiary)] bg-[var(--fill-secondary)]"
        : "text-[var(--accent-strong)] bg-[var(--accent-soft-surface)]";

  return <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${tone}`}>{status.replace("_", " ")}</span>;
}
