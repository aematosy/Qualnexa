import { spawn } from "node:child_process";

import type { ProcessExecutor } from "../core/execution/contracts.js";

/**
 * Waits until the engine closes its end, which the system does whatever way
 * the engine dies, and then stops the processes that were still running.
 */
const GUARD = `
const running = new Set();
let text = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  const lines = (text + chunk).split("\\n");
  text = lines.pop();
  for (const line of lines) running[line[0] === "+" ? "add" : "delete"](Number(line.slice(1)));
});
const stop = (signal) => {
  for (const pid of running) {
    if (process.platform === "win32") require("node:child_process").spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else try { process.kill(-pid, signal); } catch { running.delete(pid); }
  }
};
process.stdin.on("error", () => {});
process.stdin.on("close", () => {
  if (running.size === 0) return;
  stop("SIGTERM");
  if (process.platform !== "win32") setTimeout(() => stop("SIGKILL"), 3000);
});
`;

/** Runs the processes of the projects so that none outlives the engine. */
export class GuardedExecutor implements ProcessExecutor {
  constructor(private readonly inner: ProcessExecutor) {}

  execute: ProcessExecutor["execute"] = async (specification, onOutput, onSpawn) => {
    // The options of Node.js are for the projects. Detached: what stops the engine must not stop it.
    const { NODE_OPTIONS: _options, ...env } = process.env;
    const guard = spawn(process.execPath, ["-e", GUARD], { stdio: ["pipe", "ignore", "ignore"], detached: true, windowsHide: true, env });
    // Without it the tests run just the same.
    guard.on("error", () => undefined);
    guard.stdin.on("error", () => undefined);
    guard.unref();

    let pid: number | undefined;
    try {
      return await this.inner.execute(specification, onOutput, (handle) => {
        pid = handle.pid;
        if (pid) guard.stdin.write(`+${pid}\n`);
        onSpawn?.(handle);
      });
    } finally {
      guard.stdin.end(pid ? `-${pid}\n` : "");
    }
  };
}
