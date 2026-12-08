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
