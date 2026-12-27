import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { createExecutionService } from "../composition.js";
import { dataDirectory } from "../config/data-dir.js";
import { flushAllLogs } from "../core/execution/execution-log-store.js";
import { pendingExecutionWrites } from "../core/execution/execution-store.js";
import { closeDatabase, openDatabase } from "../infrastructure/persistence/database.js";
import { lockDirectory } from "../infrastructure/persistence/directory-lock.js";
import { NodeProcessExecutor } from "../infrastructure/process/node-process-executor.js";
import { runnerDirectory } from "./config.js";
import { GuardedExecutor } from "./guarded-executor.js";
import { recoverWork } from "./work.js";
import { RunnerWorker, type WorkerOptions } from "./worker.js";

/**
 * Does the work that Qualnexa sends to this computer until `signal`, with
 * everything it needs around it. Fails with RefusedError when Qualnexa no
 * longer knows this computer. Whoever calls it already did `endWithThisProcess`.
 */
export async function doWork({ onReady, ...options }: Omit<WorkerOptions, "execution"> & { onReady?: () => void }): Promise<void> {
  // Apart from the data of a local Qualnexa, whatever this terminal had configured.
  process.env.QUALNEXA_DATA_DIR = join(runnerDirectory(), "data");
  delete process.env.QUALNEXA_HOSTED;
  // Gradle leaves a process waiting for hours, that leaves the group of its command
  // and that the terminals of the user may share: here each build has its own.
  if (!process.env.GRADLE_OPTS?.includes("-Dorg.gradle.daemon=false")) process.env.GRADLE_OPTS = [process.env.GRADLE_OPTS, "-Dorg.gradle.daemon=false"].filter(Boolean).join(" ");

  // Only one works with these folders. The name is the one that earlier versions look at.
  mkdirSync(dataDirectory(), { recursive: true, mode: 0o700 });
  const release = await lockDirectory(join(dataDirectory(), "postgres.lock"));
  try {
    recoverWork(options.log);
    // Only while it works: what is known of a run is what Qualnexa has.
    await openDatabase({ memory: true });
    onReady?.();
    const processes = new NodeProcessExecutor();
    await new RunnerWorker({ ...options, execution: createExecutionService(process.platform === "win32" ? processes : new GuardedExecutor(processes)) }).run();
  } finally {
    await flushAllLogs();
    await pendingExecutionWrites();
    await closeDatabase();
    release();
  }
}
