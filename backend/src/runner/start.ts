import { existsSync, mkdirSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createInspectionService } from "../composition.js";
import { RefusedError, RunnerClient } from "./client.js";
import { pidFile, readConfig, runnerDirectory, stopFile } from "./config.js";
import { endWithThisProcess } from "./windows-job.js";
import { doWork } from "./work-session.js";
import type { WorkerOptions } from "./worker.js";

const MAX_LOG_BYTES = 5 * 1024 * 1024;

const log = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

/** Does the work Qualnexa sends to this computer, until it is stopped. */
export async function start(options: Pick<WorkerOptions, "pickFolder"> = {}): Promise<void> {
  const { server, token } = readConfig();
  if (!server || !token) throw new Error("This computer is not connected yet. Use `setup` first.");

  const directory = runnerDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const logFile = join(directory, "runner.log");
  if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > MAX_LOG_BYTES) truncateSync(logFile);

  if (process.platform === "win32" && !endWithThisProcess()) log("With this version of Node.js, tests may stay running if the runner is killed. Node.js 26.1 or later avoids it.");

  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => stop.abort());
  rmSync(stopFile(), { force: true });
  setInterval(() => { if (existsSync(stopFile())) stop.abort(); }, 1_000).unref();

  let working = false;
  try {
    await doWork({
      client: new RunnerClient(server, token), inspection: createInspectionService(), log, signal: stop.signal, ...options,
      onReady: () => {
        working = true;
        writeFileSync(pidFile(), String(process.pid));
        log(`Working for ${server}.`);
      },
    });
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    // Ending well: starting again would be refused again.
    log("Qualnexa disconnected this computer. Ask for a new code in Settings → Computers and use `setup` again.");
  } finally {
    // Of another one, when this one could not begin.
    if (working) rmSync(pidFile(), { force: true });
  }
}
