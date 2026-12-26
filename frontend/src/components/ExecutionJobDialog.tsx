import { useEffect, useRef, useState } from "react";
import { ArrowRight, ExternalLink, Loader2, Square } from "lucide-react";

import type {
  ExecutionJob,
  ExecutionLogEntry,
  ExecutionLogPage,
} from "../types/execution-job";

import { formatElapsed } from "../lib/analytics-format";
import { describeRun, formatDuration } from "../lib/execution-format";
import { useNow } from "./dashboard/useDashboard";
import { JobStatusPill } from "./JobStatusPill";
import { Alert, CopyButton, Dialog, RowsSkeleton } from "./ui";

type Props = {
  jobId: string;
  onClose: () => void;
  onOpenReport: (executionId: string) => void;
};

const POLL_INTERVAL_MS = 1200;

const LOG_PAGE_SIZE = 1000;

// Rendering hundreds of thousands of lines would freeze the dialog; the
// full log stays available through the API.
const MAX_RENDERED_LOG_LINES = 5000;

const STREAM_CLASS: Record<ExecutionLogEntry["stream"], string> = {
  stdout: "text-[#d3dbe6]",
  stderr: "text-[#ff8f85]",
  system: "text-[#86a8ff]",
};

function formatLogTime(
  timestamp: string,
): string {
  return new Date(timestamp).toLocaleTimeString(
    undefined,
    {
      hour12: false,
    },
  );
}

const TERMINAL_STATUSES =
  new Set([
    "PASSED",
    "FAILED",
    "NO_RESULTS",
    "ERROR",
    "TIMEOUT",
    "CANCELLED",
  ]);

export function ExecutionJobDialog({
  jobId,
  onClose,
  onOpenReport,
}: Props) {
  const [
    job,
    setJob,
  ] = useState<ExecutionJob | null>(
    null,
  );

  const [
    error,
    setError,
  ] = useState<string | null>(
    null,
  );

  const [
    stopping,
    setStopping,
  ] = useState(false);

  const [
    logEntries,
    setLogEntries,
  ] = useState<ExecutionLogEntry[]>(
    [],
  );

  const [logExpired, setLogExpired] = useState(false);

  const logsRef =
    useRef<HTMLDivElement | null>(
      null,
    );

  // Follow new log lines only while the user is at the bottom.
  const followLogsRef =
    useRef(true);

  useEffect(() => {
    if (!jobId) {
      setJob(null);
      return;
    }

    setStopping(false);
    setLogEntries([]);
    setLogExpired(false);
    followLogsRef.current = true;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastSeq = 0;

    // Reads every log page available now; returns whether the log is complete.
    async function fetchNewLogs(): Promise<boolean> {
      for (;;) {
        const response =
          await fetch(
            `/api/executions/jobs/${jobId}/logs?after=${lastSeq}&limit=${LOG_PAGE_SIZE}`,
          );

        if (!response.ok) {
          throw new Error(
            "Unable to load execution logs.",
          );
        }

        const page =
          (await response.json()) as ExecutionLogPage;

        if (cancelled) {
          return false;
        }

        if (page.entries.length > 0) {
          setLogEntries(
            (previous) =>
              [
                ...previous,
                ...page.entries,
              ].slice(-MAX_RENDERED_LOG_LINES),
          );
        }

        setLogExpired(Boolean(page.expired));

        lastSeq =
          page.lastSeq;

        if (!page.hasMore) {
          return page.finished;
        }
      }
    }

    async function poll() {
      try {
        const response =
          await fetch(
            `/api/executions/jobs/${jobId}`,
          );

        if (!response.ok) {
          throw new Error(
            "Unable to load execution job.",
          );
        }

        const data =
          (await response.json()) as ExecutionJob;

        if (cancelled) {
          return;
        }

        setJob(data);

        const logsComplete =
          await fetchNewLogs();

        if (cancelled) {
          return;
        }

        setError(null);

        if (
          !TERMINAL_STATUSES.has(
            data.status,
          ) ||
          !logsComplete
        ) {
          timer =
            setTimeout(
              poll,
              POLL_INTERVAL_MS,
            );
        }
      } catch (exception) {
        if (cancelled) {
          return;
        }

        setError(
          exception instanceof Error
            ? exception.message
            : "Unable to load execution job.",
        );

        timer =
          setTimeout(
            poll,
            POLL_INTERVAL_MS,
          );
      }
    }

    void poll();

    return () => {
      cancelled = true;

      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [jobId]);

  useEffect(() => {
    if (
      logsRef.current &&
      followLogsRef.current
    ) {
      logsRef.current.scrollTop =
        logsRef.current.scrollHeight;
    }
  }, [logEntries]);

  function handleLogsScroll() {
    const element =
      logsRef.current;

    if (element) {
      followLogsRef.current =
        element.scrollHeight -
          element.scrollTop -
          element.clientHeight <
        24;
    }
  }

  async function stopExecution() {
    if (!jobId) {
      return;
    }

    setStopping(true);

    try {
      const response =
        await fetch(
          `/api/executions/jobs/${jobId}/cancel`,
          {
            method: "POST",
          },
        );

      if (!response.ok) {
        const body =
          await response.json().catch(
            () => undefined,
          );

        throw new Error(
          body?.message ??
            "Unable to stop execution.",
        );
      }
    } catch (exception) {
      setError(
        exception instanceof Error
          ? exception.message
          : "Unable to stop execution.",
      );

      setStopping(false);
    }
  }

  const running = !job || !TERMINAL_STATUSES.has(job.status);
  const now = useNow(running, 1000);
  const result = job?.result;
  // The command is known once its tools are ready.
  const preparing = job?.status === "RUNNING" && !job.command && !job.ci;

  return (
    <Dialog
      title={job?.projectName ?? "Execution"}
      description={job ? [describeRun(job), job.frameworks.join(", ") || (job.ci ? undefined : "Custom command"), job.environment].filter(Boolean).join(" · ") : undefined}
      onClose={onClose}
      width="max-w-4xl"
      footer={(
        <>
          {running && <span className="mr-auto hidden text-[12.5px] text-[var(--text-quaternary)] sm:block">You can close this window. The run continues.</span>}
          {job && running && (
            <button type="button" onClick={() => void stopExecution()} disabled={stopping} className="qn-btn qn-btn-danger">
              {stopping ? <Loader2 size={14} className="animate-spin" /> : <Square size={12} />}{stopping ? "Stopping" : "Stop"}
            </button>
          )}
          <button type="button" onClick={onClose} className="qn-btn qn-btn-secondary">Close</button>
          {job && !running && <button type="button" onClick={() => onOpenReport(job.id)} className="qn-btn qn-btn-primary">Open report<ArrowRight size={14} /></button>}
        </>
      )}
    >
      {error && <Alert className="mb-4">{error}</Alert>}
      {!job && !error && <RowsSkeleton rows={6} />}

      {job && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
            <JobStatusPill status={job.status} />
            {preparing && <span className="text-[var(--text-secondary)]">Preparing the tools it needs</span>}
            <span className="font-mono tabular-nums">{job.status === "RUNNING" && job.startedAt ? formatElapsed(now - Date.parse(job.startedAt)) : job.status === "QUEUED" ? "Waiting to start" : formatDuration(job.durationMs)}</span>
            {result && (
              <span key={job.status} className="animate-fade-in flex flex-wrap gap-x-4 text-[var(--text-secondary)]">
                <span><b className="font-semibold text-[var(--badge-green-text)]">{result.passed}</b> passed</span>
                <span><b className={`font-semibold ${result.failed > 0 ? "text-[var(--badge-red-text)]" : ""}`}>{result.failed}</b> failed</span>
                {result.skipped > 0 && <span><b className="font-semibold">{result.skipped}</b> skipped</span>}
                {result.flaky > 0 && <span><b className="font-semibold text-[var(--badge-orange-text)]">{result.flaky}</b> flaky</span>}
              </span>
            )}
            {job.ci?.pipelineUrl?.startsWith("https://") && <a href={job.ci.pipelineUrl} target="_blank" rel="noreferrer noopener" className="ml-auto inline-flex items-center gap-1 font-medium text-[var(--accent-strong)]">See its output in CI<ExternalLink size={12} /></a>}
          </div>
          <div className="my-3.5 h-0.5">{running && <div className="qn-track" />}</div>

          {job.error && <div className="mb-3.5 rounded-control border border-[var(--warning-soft-border)] bg-[var(--warning-soft-surface)] px-3.5 py-2.5 text-[13px] text-[var(--badge-orange-text)]">{job.error}</div>}

          <div className="overflow-hidden rounded-control bg-[var(--code-surface)] text-[#d3dbe6]">
            {job.command && (
              <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2 font-mono text-[12px]">
                <span className="text-[#86a8ff]">$</span><code className="min-w-0 flex-1 truncate" title={job.command}>{job.command}</code><CopyButton value={job.command} label="Copy the command" />
              </div>
            )}
            <div ref={logsRef} onScroll={handleLogsScroll} tabIndex={0} role="log" aria-label="Execution log" className="h-[min(46vh,420px)] overflow-y-auto px-3.5 py-2.5 font-mono text-[12px] leading-5">
              {logEntries.length === 0 && <div className="text-[#8a97a8]">{running ? "Waiting for output…" : logExpired ? "The log of this run was deleted for its age." : job.ci ? "The log of this run stays in its CI pipeline." : "This run printed nothing."}</div>}
              {(logEntries[0]?.seq ?? 1) > 1 && <div className="mb-1 text-[#8a97a8]">Showing the last {logEntries.length} lines.</div>}
              {logEntries.map((entry) => (
                <div key={entry.seq} className="flex gap-3">
                  <span className="shrink-0 select-none text-[#66758a]">{formatLogTime(entry.timestamp)}</span>
                  <span className={`min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${STREAM_CLASS[entry.stream]}`}>{entry.text || "\u00a0"}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
}
