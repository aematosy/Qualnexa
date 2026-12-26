import { existsSync, mkdirSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createExecutionService, createInspectionService } from "../composition.js";
import { dataDirectory } from "../config/data-dir.js";
import { flushAllLogs } from "../core/execution/execution-log-store.js";
import { pendingExecutionWrites } from "../core/execution/execution-store.js";
import { closeDatabase, openDatabase } from "../infrastructure/persistence/database.js";
import { lockDirectory } from "../infrastructure/persistence/directory-lock.js";
import { NodeProcessExecutor } from "../infrastructure/process/node-process-executor.js";
import { RefusedError, RunnerClient } from "./client.js";
import { pidFile, readConfig, runnerDirectory, stopFile } from "./config.js";
import { GuardedExecutor } from "./guarded-executor.js";
import { endWithThisProcess } from "./windows-job.js";
import { recoverWork } from "./work.js";
import { RunnerWorker, type WorkerOptions } from "./worker.js";

const MAX_LOG_BYTES = 5 * 1024 * 1024;

const log = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

/** Does the work Qualnexa sends to this computer, until it is stopped. */
export async function start(options: Pick<WorkerOptions, "pickFolder"> = {}): Promise<void> {
  const { server, token } = readConfig();
  if (!server || !token) throw new Error("This computer is not connected yet. Use `setup` first.");

  const directory = runnerDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // Apart from the data of a local Qualnexa, whatever this terminal had configured.
  process.env.QUALNEXA_DATA_DIR = join(directory, "data");
  delete process.env.QUALNEXA_HOSTED;
  // Gradle leaves a process waiting for hours, that leaves the group of its command
  // and that the terminals of the user may share: here each build has its own.
  process.env.GRADLE_OPTS = [process.env.GRADLE_OPTS, "-Dorg.gradle.daemon=false"].filter(Boolean).join(" ");

  const logFile = join(directory, "runner.log");
  if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > MAX_LOG_BYTES) truncateSync(logFile);

  const windows = process.platform === "win32";
  if (windows && !endWithThisProcess()) log("With this version of Node.js, tests may stay running if the runner is killed. Node.js 26.1 or later avoids it.");

  // Only one works with these folders. The name is the one that earlier versions look at.
  mkdirSync(dataDirectory(), { recursive: true, mode: 0o700 });
  const release = await lockDirectory(join(dataDirectory(), "postgres.lock"));
  recoverWork(log);
  // Only while it works: what is known of a run is what Qualnexa has.
  await openDatabase({ memory: true });
  writeFileSync(pidFile(), String(process.pid));

  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => stop.abort());
  rmSync(stopFile(), { force: true });
  setInterval(() => { if (existsSync(stopFile())) stop.abort(); }, 1_000).unref();
  log(`Working for ${server}.`);

  try {
    await new RunnerWorker({ client: new RunnerClient(server, token), inspection: createInspectionService(), execution: createExecutionService(windows ? new NodeProcessExecutor() : new GuardedExecutor(new NodeProcessExecutor())), log, signal: stop.signal, ...options }).run();
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    // Ending well: starting again would be refused again.
    log("Qualnexa disconnected this computer. Ask for a new code in Settings → Computers and use `setup` again.");
  } finally {
    await flushAllLogs();
    await pendingExecutionWrites();
    await closeDatabase();
    rmSync(pidFile(), { force: true });
    release();
  }
}
