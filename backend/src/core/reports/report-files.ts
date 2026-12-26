import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

import { openReportArchive, reportEntryPage, type ReportEntry } from "../../results/report-archive.js";
import type { ExecutionJob } from "../execution/model.js";
import { openArtifact } from "../storage/execution-files.js";
import type { StoredFile } from "../../infrastructure/storage/file-store.js";

const MAX_OPEN = 4;
const IDLE_MS = 10 * 60 * 1000;

interface OpenArchive {
  directory: string;
  entries: Map<string, ReportEntry>;
}

/** Archives being read. Each page of a report asks for many files: the archive is brought once. */
const open = new Map<string, { archive: Promise<OpenArchive | undefined>; timer: NodeJS.Timeout }>();

function forget(key: string): void {
  const entry = open.get(key);
  if (!entry) return;
  open.delete(key);
  clearTimeout(entry.timer);
  // A download in progress may still hold the file (Windows refuses to delete it).
  void entry.archive.then((archive) => archive && rm(archive.directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 1_000 })).catch(() => undefined);
}

async function bring(executionId: string, relativePath: string): Promise<OpenArchive | undefined> {
  const file = await openArtifact(executionId, relativePath);
  if (!file) return undefined;
  const directory = await mkdtemp(join(tmpdir(), "qualnexa-report-"));
  try {
    const path = join(directory, "report.zip");
    await pipeline(file.stream, createWriteStream(path));
    // Not a zip, or a damaged one: it can be downloaded, there is nothing to open.
    return { directory, entries: await openReportArchive(path).catch(() => new Map<string, ReportEntry>()) };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

async function archiveOf(executionId: string, relativePath: string): Promise<OpenArchive | undefined> {
  const key = `${executionId}/${relativePath}`;
  const existing = open.get(key);
  if (existing) {
    existing.timer.refresh();
    return existing.archive;
  }

  const oldest = open.size >= MAX_OPEN ? open.keys().next().value : undefined;
  if (oldest !== undefined) forget(oldest);

  const archive = bring(executionId, relativePath);
  open.set(key, { archive, timer: setTimeout(() => forget(key), IDLE_MS).unref() });
  archive.then((value) => { if (!value) forget(key); }, () => forget(key));
  return archive;
}

/** Closes what is open (tests, shutdown). */
export async function closeReports(): Promise<void> {
  const pending = [...open.values()].map((entry) => entry.archive.catch(() => undefined));
  for (const key of open.keys()) forget(key);
  await Promise.all(pending);
}

const isArchive = (name: string) => name.toLowerCase().endsWith(".zip");

/** Where the report of an artifact starts; undefined when it is not a report. */
export async function reportStart(job: ExecutionJob, index: number): Promise<string | undefined> {
  const artifact = job.artifacts[index];
  if (!artifact) return undefined;
  if (!isArchive(artifact.name)) return /\.html?$/i.test(artifact.name) ? artifact.relativePath : undefined;
  const archive = await archiveOf(job.id, artifact.relativePath);
  return archive && reportEntryPage([...archive.entries.keys()]);
}

/** A file of the report: from its archive, or one of the files the execution lists. */
export async function openReportFile(job: ExecutionJob, index: number, path: string): Promise<StoredFile | undefined> {
  const artifact = job.artifacts[index];
  if (!artifact) return undefined;

  if (isArchive(artifact.name)) {
    const entry = (await archiveOf(job.id, artifact.relativePath))?.entries.get(path);
    // The declared size may be wrong, so it is not promised to the browser.
    return entry && { stream: entry.open(), sizeBytes: undefined };
  }
  return job.artifacts.some((item) => item.relativePath === path) ? openArtifact(job.id, path) : undefined;
}
