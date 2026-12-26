import { CircleCheck, Loader2, Play, TriangleAlert } from "lucide-react";

import type { ExecutionPlan } from "../types/execution";
import { Alert, Dialog, RowsSkeleton } from "./ui";

interface Props {
  plan: ExecutionPlan | null;
  loading: boolean;
  /** The execution was requested; a second click must not start another. */
  starting: boolean;
  error: string | null;
  onClose: () => void;
  onExecute: () => void;
}

const SHOWN_TESTS = 200;

/** Last look before running: what will run and whether the machine is ready. */
export function ExecutionPlanDialog({ plan, loading, starting, error, onClose, onExecute }: Props) {
  const ready = plan?.status === "READY";

  return (
    <Dialog
      title="Review the execution"
      description={plan ? plan.testCount === 0 ? plan.projectName : `${plan.testCount} ${plan.testCount === 1 ? "test" : "tests"} in ${plan.containerCount} ${plan.containerCount === 1 ? "file" : "files"}` : loading ? "Checking that everything is ready" : undefined}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose} className="qn-btn qn-btn-secondary">{plan ? "Cancel" : "Close"}</button>
          <button type="button" disabled={!ready || starting} onClick={onExecute} className="qn-btn qn-btn-primary">
            {starting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}{starting ? "Starting" : "Execute"}
          </button>
        </>
      )}
    >
      {error && <Alert className={plan ? "mb-5" : ""}>{error}</Alert>}
      {loading && <RowsSkeleton rows={5} />}

      {plan && (
        <>
          <h3 className="mb-2 text-[13px] font-semibold">{ready ? "Ready to run" : "Fix this before running"}</h3>
          <ul className="mb-5 overflow-hidden rounded-control border border-[var(--hairline)]">
            {plan.readiness.map((check) => (
              <li key={check.id} className="flex items-start gap-2.5 border-b border-[var(--hairline)] px-3.5 py-2.5 last:border-0">
                {check.status === "PASS" ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-[var(--status-passed)]" /> : <TriangleAlert size={15} className="mt-0.5 shrink-0 text-[var(--badge-orange-text)]" />}
                <span className="min-w-0 text-[13px]"><span className="font-medium">{check.label}</span><span className="sr-only">: {check.status}</span><span className="block break-words text-[12.5px] text-[var(--text-tertiary)]">{check.message.replace(" unspecified", "")}</span></span>
              </li>
            ))}
          </ul>

          <h3 className="mb-2 text-[13px] font-semibold">Tests that will run</h3>
          {plan.selectedTests.length === 0 ? <p className="text-[13px] text-[var(--text-tertiary)]">{plan.frameworks.length === 0 && plan.buildTools.length === 0 ? "The workflow or the command decides which tests run." : "The command decides which tests run."}</p> : (
            <ul className="max-h-72 overflow-y-auto rounded-control border border-[var(--hairline)]">
              {plan.selectedTests.slice(0, SHOWN_TESTS).map((test) => (
                <li key={test.id} className="border-b border-[var(--hairline)] px-3.5 py-2 last:border-0">
                  <div className="text-[13px]">{test.name}</div>
                  <div className="truncate font-mono text-[11.5px] text-[var(--text-quaternary)]">{test.path}{test.line ? `:${test.line}` : ""}</div>
                </li>
              ))}
              {plan.selectedTests.length > SHOWN_TESTS && <li className="px-3.5 py-2 text-[12.5px] text-[var(--text-tertiary)]">and {plan.selectedTests.length - SHOWN_TESTS} more</li>}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
