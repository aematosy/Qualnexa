import type {
  ExecutionJobStatus,
  ExecutionTestResult,
} from "../types/execution-job";

type Tone = "green" | "red" | "orange" | "gray" | "blue";

const TONES: Record<Tone, string> = {
  green: "bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]",
  red: "bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]",
  orange: "bg-[var(--warning-soft-surface)] text-[var(--badge-orange-text)]",
  gray: "bg-[var(--fill-tertiary)] text-[var(--text-tertiary)]",
  blue: "bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]",
};

const JOB: Record<ExecutionJobStatus, { label: string; tone: Tone; help?: string }> = {
  QUEUED: { label: "Queued", tone: "blue" },
  RUNNING: { label: "Running", tone: "blue" },
  PASSED: { label: "Passed", tone: "green" },
  FAILED: { label: "Failed", tone: "red", help: "The tests ran and at least one failed" },
  NO_RESULTS: { label: "No results", tone: "gray", help: "The process finished, but no test was verified: none ran, all were skipped or there are no results" },
  ERROR: { label: "Error", tone: "orange", help: "The execution could not complete for a technical reason" },
  TIMEOUT: { label: "Timed out", tone: "orange" },
  CANCELLED: { label: "Cancelled", tone: "gray" },
};

const TEST: Record<ExecutionTestResult["status"], { label: string; tone: Tone; help?: string }> = {
  PASSED: { label: "Passed", tone: "green" },
  FAILED: { label: "Failed", tone: "red" },
  SKIPPED: { label: "Skipped", tone: "gray" },
  FLAKY: { label: "Flaky", tone: "orange", help: "Failed first and passed on a retry" },
};

export function jobStatusLabel(status: ExecutionJobStatus): string {
  return JOB[status].label;
}

function Pill({ label, tone, help, live = false }: { label: string; tone: Tone; help?: string; live?: boolean }) {
  return (
    <span title={help} className={`inline-flex h-[21px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-chip px-2 text-[12px] font-medium ${TONES[tone]}`}>
      <span className="relative flex h-1.5 w-1.5" aria-hidden>
        {live && <span className="qn-pulse-ring absolute inset-0 rounded-full bg-current" />}
        <span className="relative h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      {label}
    </span>
  );
}

/** Status of an execution, the same everywhere. */
export function JobStatusPill({ status }: { status: ExecutionJobStatus }) {
  return <Pill {...JOB[status]} live={status === "RUNNING"} />;
}

/** Status of one test inside an execution. */
export function TestStatusPill({ status }: { status: ExecutionTestResult["status"] }) {
  return <Pill {...TEST[status]} />;
}
