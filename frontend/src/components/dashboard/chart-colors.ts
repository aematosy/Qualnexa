import type {
  ExecutionJobStatus,
} from "../../types/execution-job";

/** Execution outcomes in stacking order (bottom → top) with their reserved colors. */
export const OUTCOMES = [
  { key: "passed", label: "Passed", color: "var(--status-passed)" },
  { key: "failed", label: "Failed", color: "var(--status-failed)" },
  { key: "errors", label: "Error / timeout", color: "var(--status-error)" },
  { key: "noResults", label: "No results", color: "var(--status-no-results)" },
  { key: "cancelled", label: "Cancelled", color: "var(--status-cancelled)" },
] as const;

export type OutcomeKey = (typeof OUTCOMES)[number]["key"];

export function statusColor(
  status: ExecutionJobStatus,
): string {
  switch (status) {
    case "PASSED": return "var(--status-passed)";
    case "FAILED": return "var(--status-failed)";
    case "ERROR":
    case "TIMEOUT": return "var(--status-error)";
    case "NO_RESULTS": return "var(--status-no-results)";
    case "CANCELLED": return "var(--status-cancelled)";
    default: return "var(--status-running)";
  }
}
