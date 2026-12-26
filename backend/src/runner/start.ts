import { existsSync, mkdirSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createExecutionService, createInspectionService } from "../composition.js";
import { flushAllLogs } from "../core/execution/execution-log-store.js";
import { pendingExecutionWrites, recoverInterruptedExecutions } from "../core/execution/execution-store.js";
import { closeDatabase, openDatabase } from "../infrastructure/persistence/database.js";
import { RefusedError, RunnerClient } from "./client.js";
import { readConfig, runnerDirectory } from "./config.js";
import { pidFile, stopFile } from "./setup.js";
import { RunnerWorker } from "./worker.js";

const MAX_LOG_BYTES = 5 * 1024 * 1024;

const log = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

/** Does the work Qualnexa sends to this computer, until it is stopped. */
export async function start(): Promise<void> {
  const { server, token } = readConfig();
  if (!server || !token) throw new Error("This computer is not connected yet. Use `setup` first.");

  const directory = runnerDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // Apart from the data of a local Qualnexa, whatever this terminal had configured.
  process.env.QUALNEXA_DATA_DIR = join(directory, "data");
  delete process.env.QUALNEXA_HOSTED;

  const logFile = join(directory, "runner.log");
  if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > MAX_LOG_BYTES) truncateSync(logFile);

  await openDatabase({ directory: join(directory, "data", "postgres") });
  await recoverInterruptedExecutions();
  writeFileSync(pidFile(), String(process.pid));

  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => stop.abort());
  rmSync(stopFile(), { force: true });
  setInterval(() => { if (existsSync(stopFile())) stop.abort(); }, 1_000).unref();
  log(`Working for ${server}.`);

  try {
    await new RunnerWorker({ client: new RunnerClient(server, token), inspection: createInspectionService(), execution: createExecutionService(), log, signal: stop.signal }).run();
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    // Ending well: starting again would be refused again.
    log("Qualnexa disconnected this computer. Ask for a new code in Settings → Computers and use `setup` again.");
  } finally {
    await flushAllLogs();
    await pendingExecutionWrites();
    await closeDatabase();
    rmSync(pidFile(), { force: true });
  }
}
