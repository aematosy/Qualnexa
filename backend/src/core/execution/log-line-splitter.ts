import type {
  ExecutionLogStream,
} from "./model.js";

/** Longest text kept in one log entry; longer lines are split. */
export const MAX_LOG_LINE_LENGTH = 16 * 1024;

export interface LogLine {
  stream: Exclude<ExecutionLogStream, "system">;
  text: string;
}

type OutputStream = LogLine["stream"];

function splitLong(
  stream: OutputStream,
  text: string,
): LogLine[] {

  const lines: LogLine[] = [];

  for (
    let start = 0;
    start < text.length || lines.length === 0;
    start += MAX_LOG_LINE_LENGTH
  ) {
    lines.push({
      stream,
      text: text.slice(start, start + MAX_LOG_LINE_LENGTH),
    });
  }

  return lines;
}

/**
 * Turns arbitrary process output chunks into whole lines, per stream.
 * A chunk may end mid-line: the rest waits for the next chunk of the same
 * stream, or for flush() when the process ends.
 */
export class LogLineSplitter {

  private readonly partial: Record<OutputStream, string> = {
    stdout: "",
    stderr: "",
  };

  push(
    stream: OutputStream,
    text: string,
  ): LogLine[] {

    const pieces =
      (this.partial[stream] + text).split("\n");

    let rest =
      pieces.pop() ?? "";

    const lines =
      pieces.flatMap(
        (piece) =>
          splitLong(
            stream,
            piece.endsWith("\r")
              ? piece.slice(0, -1)
              : piece,
          ),
      );

    // Never buffer more than one entry's worth of an unterminated line.
    while (rest.length >= MAX_LOG_LINE_LENGTH) {
      lines.push({
        stream,
        text: rest.slice(0, MAX_LOG_LINE_LENGTH),
      });

      rest =
        rest.slice(MAX_LOG_LINE_LENGTH);
    }

    this.partial[stream] = rest;

    return lines;
  }

  /** Returns whatever is left without a trailing newline. */
  flush(): LogLine[] {

    const lines: LogLine[] = [];

    for (const stream of ["stdout", "stderr"] as const) {
      const rest =
        this.partial[stream].replace(/\r$/, "");

      if (rest.length > 0) {
        lines.push({ stream, text: rest });
      }

      this.partial[stream] = "";
    }

    return lines;
  }
}
