import {
  exec,
} from "node:child_process";

// On Windows, Node refuses to start .cmd and .bat files (npx, mvn, gradlew) by itself.
import spawn from "cross-spawn";

import type {
  ProcessExecutor,
} from "../../core/execution/contracts.js";

import type {
  ProcessOutputListener,
  ProcessResult,
  ProcessSpawnListener,
  ProcessSpecification,
} from "../../core/execution/model.js";

import {
  DEFAULT_TIMEOUT_MS,
  KILL_ESCALATION_MS,
} from "../../core/execution/execution-limits.js";

const isWindows =
  process.platform === "win32";

function killProcessTree(
  pid: number,
  signal:
    "SIGTERM" | "SIGKILL",
): void {

  if (isWindows) {
    exec(
      `taskkill /pid ${pid} /T /F`,
    );

    return;
  }

  try {
    process.kill(
      -pid,
      signal,
    );
  } catch {
    try {
      process.kill(
        pid,
        signal,
      );
    } catch {
      // Process already gone.
    }
  }
}

export class NodeProcessExecutor
implements ProcessExecutor {

  async execute(
    specification:
      ProcessSpecification,

    onOutput?:
      ProcessOutputListener,

    onSpawn?:
      ProcessSpawnListener,
  ): Promise<ProcessResult> {

    const startedAt =
      new Date().toISOString();

    const timeoutMs =
      specification.timeoutMs ??
      DEFAULT_TIMEOUT_MS;

    return new Promise(
      (
        resolve,
        reject,
      ) => {
        const processHandle =
          spawn(
            specification.executable,
            specification.arguments,
            {
              cwd:
                specification.workingDirectory,

              env: {
                ...process.env,
                ...specification.environment,
              },

              shell: false,

              detached:
                !isWindows,
            },
          );

        let timedOut = false;
        let killEscalationTimer:
          NodeJS.Timeout | undefined;

        // Only report a handle once the process really started, so a
        // command that cannot start is never announced as running.
        processHandle.on(
          "spawn",
          () => {
            onSpawn?.({
              pid: processHandle.pid,
              kill: (
                signal = "SIGTERM",
              ) => {
                if (processHandle.pid) {
                  killProcessTree(
                    processHandle.pid,
                    signal,
                  );
                }
              },
            });
          },
        );

        const timeoutTimer =
          setTimeout(
            () => {
              timedOut = true;

              if (processHandle.pid) {
                killProcessTree(
                  processHandle.pid,
                  "SIGTERM",
                );
              }

              killEscalationTimer =
                setTimeout(
                  () => {
                    if (processHandle.pid) {
                      killProcessTree(
                        processHandle.pid,
                        "SIGKILL",
                      );
                    }
                  },
                  KILL_ESCALATION_MS,
                );
            },
            timeoutMs,
          );

        // Decode per stream so multi-byte characters split across chunks
        // are not corrupted.
        processHandle.stdout?.setEncoding("utf8");
        processHandle.stderr?.setEncoding("utf8");

        processHandle.stdout?.on(
          "data",
          (chunk) => {
            const text =
              chunk.toString();

            onOutput?.({
              stream: "stdout",
              text,
            });
          },
        );

        processHandle.stderr?.on(
          "data",
          (chunk) => {
            const text =
              chunk.toString();

            onOutput?.({
              stream: "stderr",
              text,
            });
          },
        );

        processHandle.on(
          "error",
          (error) => {
            clearTimeout(
              timeoutTimer,
            );

            if (killEscalationTimer) {
              clearTimeout(
                killEscalationTimer,
              );
            }

            reject(error);
          },
        );

        processHandle.on(
          "close",
          (code) => {
            clearTimeout(
              timeoutTimer,
            );

            if (killEscalationTimer) {
              clearTimeout(
                killEscalationTimer,
              );
            }

            resolve({
              exitCode:
                code ?? -1,

              startedAt,

              finishedAt:
                new Date().toISOString(),

              timedOut,
            });
          },
        );
      },
    );
  }
}
