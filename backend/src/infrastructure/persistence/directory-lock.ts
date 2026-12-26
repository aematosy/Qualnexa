import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const BEAT_MS = 2_000;
/** Longer than a restart takes, and than several beats of a live owner. */
const WAIT_MS = 10_000;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function read(file: string): { content: string; beat: number } | undefined {
  try {
    return { content: readFileSync(file, "utf8"), beat: statSync(file).mtimeMs };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Lets a single process use a directory: the embedded database does not
 * protect its files, and two writers would damage them. The owner keeps
 * touching the file, so one left by a crash is recognised even when the
 * system reuses its pid. Plain files work the same on macOS, Linux and
 * Windows. Returns the function that releases the lock.
 */
export async function lockDirectory(file: string, waitMs = WAIT_MS, beatMs = BEAT_MS): Promise<() => void> {
  const mine = `${process.pid} ${randomUUID()}`;
  const first = read(file);
  const deadline = Date.now() + waitMs;

  for (;;) {
    try {
      writeFileSync(file, mine, { flag: "wx", mode: 0o600 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }

    const current = read(file);
    if (!current) continue;

    const expired = Date.now() >= deadline;
    // Same owner and not a single beat in the whole wait: nobody is behind it.
    const silent = expired && first !== undefined && current.content === first.content && current.beat === first.beat;

    if (silent || !isRunning(Number.parseInt(current.content, 10))) {
      if (read(file)?.content === current.content) rmSync(file, { force: true });
      continue;
    }

    if (expired) throw new Error("Another Qualnexa backend is already using this data directory. Stop it first.");
    await sleep(200);
  }

  const beat = setInterval(() => {
    try {
      utimesSync(file, new Date(), new Date());
    } catch {
      // The next beat tries again.
    }
  }, beatMs);
  beat.unref();

  return () => {
    clearInterval(beat);
    if (read(file)?.content === mine) rmSync(file, { force: true });
  };
}
