import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import type { ProcessExecutor } from "../core/execution/contracts.js";

/**
 * Waits until the engine closes its end, which the system does whatever way
 * the engine dies, and then stops the processes that were still running.
 *
 * Windows ends the first process of each command together with the engine, but
 * not the ones that it started (npx, mvn and gradle are scripts that start
 * others): those are found by who started them. Only the ones that began after
 * this guard, because Windows uses the same numbers again.
 */
const GUARD = `
const { spawn } = require("node:child_process");
const { join } = require("node:path");
const since = Number(process.argv[1]);
const running = new Set();
let text = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  const lines = (text + chunk).split("\\n");
  text = lines.pop();
  for (const line of lines) running[line[0] === "+" ? "add" : "delete"](Number(line.slice(1)));
});
const stop = (signal) => {
  for (const pid of running) try { process.kill(-pid, signal); } catch { running.delete(pid); }
};
const stopWindows = () => {
  const pids = [...running].join(",");
  const script = "$since = [DateTimeOffset]::FromUnixTimeMilliseconds(" + since + ").LocalDateTime; "
    + "Get-CimInstance Win32_Process | Where-Object { $_.CreationDate -ge $since -and (@(" + pids + ") -contains $_.ProcessId -or @(" + pids + ") -contains $_.ParentProcessId) } "
    + "| ForEach-Object { taskkill.exe /PID $_.ProcessId /T /F }";
  const powershell = join(process.env.SystemRoot || "C:\\\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  spawn(powershell, ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "ignore", windowsHide: true });
};
process.stdin.on("error", () => {});
process.stdin.on("close", () => {
  if (running.size === 0) return;
  if (process.platform === "win32") return stopWindows();
  stop("SIGTERM");
  setTimeout(() => stop("SIGKILL"), 3000);
});
`;

/** Runs the processes of the projects so that none outlives the engine. */
export class GuardedExecutor implements ProcessExecutor {
  constructor(private readonly inner: ProcessExecutor) {}

  execute: ProcessExecutor["execute"] = async (specification, onOutput, onSpawn) => {
    // The options of Node.js are for the projects. Detached: what stops the engine must not stop it.
    // In no folder of anyone: Windows does not let delete the one where a process is.
    const { NODE_OPTIONS: _options, ...env } = process.env;
    const guard = spawn(process.execPath, ["-e", GUARD, String(Date.now())], { stdio: ["pipe", "ignore", "ignore"], detached: true, windowsHide: true, cwd: tmpdir(), env });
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
