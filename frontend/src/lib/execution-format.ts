import type {
  ExecutionSelection,
} from "../types/execution.ts";

function fileName(
  path: string,
): string {
  return path.split("/").pop() || path;
}

/** Short, human description of what an execution selected to run. */
export function describeSelection(
  selection: ExecutionSelection | undefined,
): string {

  if (!selection) {
    return "Selection not recorded";
  }

  switch (selection.type) {
    case "ALL":
      return "All tests";

    case "CONTAINER":
      return fileName(selection.containerId);

    case "TESTS":
      {
        const base =
          selection.testIds.length === 1
            ? fileName(selection.testIds[0] as string)
            : `${selection.testIds.length} tests`;
        const rows =
          Object.values(selection.exampleLines ?? {}).reduce((sum, lines) => sum + lines.length, 0);

        return rows > 0 ? `${base} · ${rows} example row${rows === 1 ? "" : "s"}` : base;
      }

    case "LABELS": {
      const labels =
        selection.labels.join(
          selection.labelMatch === "ALL" ? " and " : " or ",
        );

      return selection.containerId
        ? `${labels} in ${fileName(selection.containerId)}`
        : labels;
    }
  }
}

export function formatDuration(
  durationMs: number | undefined,
): string {

  if (durationMs === undefined) {
    return "—";
  }

  if (durationMs < 1000) {
    return `${durationMs} ms`;
  }

  const seconds = Math.round(durationMs / 1000);

  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;

  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

/** `Dec 25, 5:43 PM`. */
export function formatDateTime(
  value: string | undefined,
): string {
  return value === undefined
    ? "—"
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export function formatBytes(
  bytes: number,
): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What an execution ran: its selection, or its origin when a pipeline published it. */
export function describeRun(
  run: { selection?: ExecutionSelection; trigger: string; ci?: object },
): string {
  if (run.selection !== undefined) return describeSelection(run.selection);
  if (run.trigger === "CI") return "Published from CI";
  // Started here, for its workflow to run it.
  return run.ci ? "Run in GitHub" : describeSelection(undefined);
}

/** "node 22" or "npm". Detectors write "unspecified" when the project names no version. */
export function toolLabel(tool: { type: string; versionConstraint?: string }): string {
  const version = tool.versionConstraint === "unspecified" ? undefined : tool.versionConstraint;
  return [tool.type.toLowerCase(), version].filter(Boolean).join(" ");
}
