import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

import unzipper from "unzipper";

import { toolsDirectory } from "../../config/tools-dir.js";

/** Nothing arrives for this long: the connection is lost. */
const STALLED_MS = 60_000;
const REQUEST_MS = 30_000;

export interface InstallContext {
  log: (text: string) => void;
  signal: AbortSignal;
}

export interface Download {
  /** What people call it: "Java 17.0.21". */
  label: string;
  /** Folder of its own: one per version. */
  folder: string;
  url: string;
  checksum: { algorithm: "sha256" | "sha512"; value: string };
}

const installing = new Map<string, Promise<string>>();

export async function requestText(url: string, signal: AbortSignal): Promise<string> {
  return (await request(url, AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]))).text();
}

async function request(url: string, signal: AbortSignal): Promise<Response> {
  const { host } = new URL(url);
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(`${host} cannot be reached${code ? ` (${code})` : ""}.`, { cause: error });
  }
  if (!response.ok || !response.body) throw new Error(`${host} answered ${response.status}.`);
  return response;
}

/** The folder of the tool, downloaded the first time that it is needed. */
export function install(download: Download, context: InstallContext): Promise<string> {
  const target = join(toolsDirectory(), download.folder);
  if (existsSync(target)) return Promise.resolve(target);

  const running = installing.get(target);
  if (running) {
    context.log(`Waiting for the download of ${download.label}, which already started.`);
    // If who started it cancels, this one does it.
    return running.catch(() => install(download, context));
  }
  const work = fetchTool(download, target, context).finally(() => installing.delete(target));
  installing.set(target, work);
  return work;
}

async function fetchTool(download: Download, target: string, { log, signal }: InstallContext): Promise<string> {
  const work = join(toolsDirectory(), `.download-${randomUUID()}`);
  const file = join(work, basename(new URL(download.url).pathname));
  const unpacked = join(work, "content");
  await mkdir(unpacked, { recursive: true });

  try {
    await save(download, file, log, signal);
    if (file.endsWith(".zip")) await (await unzipper.Open.file(file)).extract({ path: unpacked });
    else await promisify(execFile)("tar", ["-xzf", file, "-C", unpacked], { signal });

    // Archives hold one folder with everything inside.
    const [first, ...rest] = await readdir(unpacked, { withFileTypes: true });
    if (!first) throw new Error(`The download of ${download.label} is empty.`);
    const content = rest.length === 0 && first.isDirectory() ? join(unpacked, first.name) : unpacked;
    // Complete or nothing: another process may have put it there meanwhile.
    await rename(content, target).catch((error: unknown) => { if (!existsSync(target)) throw error; });
    log(`${download.label} is ready.`);
    return target;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function save(download: Download, file: string, log: (text: string) => void, signal: AbortSignal): Promise<void> {
  const stalled = new AbortController();
  let timer = setTimeout(() => stalled.abort(), STALLED_MS);
  try {
    const response = await request(download.url, AbortSignal.any([signal, stalled.signal]));
    const total = Number(response.headers.get("content-length") ?? 0);
    log(`Downloading ${download.label}${total > 0 ? ` (${Math.max(1, Math.round(total / 1e6))} MB)` : ""} from ${new URL(download.url).host}. It is kept for the next runs.`);

    const hash = createHash(download.checksum.algorithm);
    let received = 0;
    let told = 0;
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      new Transform({
        transform(chunk: Buffer, _encoding, done) {
          clearTimeout(timer);
          timer = setTimeout(() => stalled.abort(), STALLED_MS);
          hash.update(chunk);
          received += chunk.length;
          const quarter = total > 2e7 ? Math.floor((received / total) * 4) : 0;
          if (quarter > told && quarter < 4) log(`${download.label}: ${quarter * 25} %`);
          told = Math.max(told, quarter);
          done(null, chunk);
        },
      }),
      createWriteStream(file),
      { signal },
    );
    if (hash.digest("hex") !== download.checksum.value.toLowerCase()) throw new Error(`The download of ${download.label} is damaged or was changed on the way. It is not used.`);
  } catch (error) {
    if (stalled.signal.aborted) throw new Error(`The download of ${download.label} stopped half way.`, { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
