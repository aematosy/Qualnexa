import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

import { install } from "./autostart.js";
import { RunnerClient } from "./client.js";
import { readConfig, runnerDirectory, serverAddress, writeConfig } from "./config.js";

export const pidFile = () => join(runnerDirectory(), "runner.pid");
/** Asks the runner to end: Windows has no signal for a program without a window. */
export const stopFile = () => join(runnerDirectory(), "stop");
const STOP_WAIT_MS = 20_000;

export function isRunning(): boolean {
  try {
    process.kill(Number.parseInt(readFileSync(pidFile(), "utf8"), 10), 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export async function stopRunning(): Promise<void> {
  if (!isRunning()) return;
  writeFileSync(stopFile(), "");
  for (const end = Date.now() + STOP_WAIT_MS; isRunning() && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 200));
  rmSync(stopFile(), { force: true });
}

/** Exchanges the code of a published Qualnexa for the token of this computer. */
export async function connectTo(address: string, code: string): Promise<{ server: string; name: string }> {
  const server = serverAddress(address);
  const config = readConfig();
  const answer = await new RunnerClient(server).connect({
    code, name: hostname().replace(/\.local$/, "").slice(0, 80) || "Computer", platform: process.platform,
    earlierToken: config.server === server ? config.token : undefined,
  });
  writeConfig({ ...config, server, token: answer.token });
  return { server, name: answer.name };
}

/** Leaves the runner working, now and every time the computer starts. */
export async function keepRunning(): Promise<void> {
  // The other systems replace the one that runs; Windows would leave two.
  if (process.platform === "win32") await stopRunning();
  await install();
}
