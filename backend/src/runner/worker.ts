import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { readTestSource, type TestSource } from "../adapters/source/test-source-reader.js";
import { selectionSchema, toolVersionsSchema } from "../api/execution-routes.js";
import { artifactsDirectoryFor } from "../config/artifacts-dir.js";
import { insideDirectory } from "../config/data-dir.js";
import { getExecutionJobOfAnySpace, isActiveStatus } from "../core/execution/execution-store.js";
import { readLogEntries } from "../core/execution/execution-log-store.js";
import type { ExecutionService } from "../core/execution/execution-service.js";
import type { ExecutionJob } from "../core/execution/model.js";
import { prepareExecutionPlan } from "../core/execution/prepare-plan.js";
import type { ProjectManifest } from "../core/project/model.js";
import { computerTools } from "../environment/computer-tools.js";
import { onlyThisRun } from "../environment/toolchain/only-this-run.js";
import { run } from "../infrastructure/persistence/database.js";
import { MAX_RESULT_BYTES, type FolderAnswer, type Question, type QuestionAnswer, type RunnerEvents, type RunnerResult, type RunnerTask, type ShareChange, type SharedProject } from "../core/runners/protocol.js";
import { RefusedError, type RunnerClient } from "./client.js";
import { configVersion, readConfig, withFolder, writeConfig, type SharedFolder } from "./config.js";
import { ProjectFinder, type FoundProject, type Inspector } from "./find-projects.js";
import { NoPickerError, shareFolder, type PickFolder } from "./share-folder.js";
import { beginWork, clearWork, forgetOldWork, keepWork, KEEP_DAYS, undoWork } from "./work.js";

/** How often the folders are read again, to notice new or changed tests. */
const RESCAN_MS = 10 * 60_000;
const REPORT_EVERY_MS = 1_500;
const MAX_WAIT_MS = 60_000;
const MAX_LINE = 20_000;
const BATCH_CHARS = 1_000_000;
/** Room for the report and the envelope of the request. */
const MAX_FILES_BYTES = MAX_RESULT_BYTES - 1024 * 1024;

/** For whoever shows it on this computer. */
export interface WorkerState {
  /** Names of the projects that can be run from Qualnexa. */
  projects: string[];
  /** The one that is running. */
  running?: string | undefined;
}

export interface WorkerOptions {
  client: RunnerClient;
  inspection: Inspector;
  execution: ExecutionService;
  log: (text: string) => void;
  signal: AbortSignal;
  reportEveryMs?: number | undefined;
  /** Without it this program opens no window. */
  pickFolder?: PickFolder | undefined;
  /** Called when what it shares, or what it is running, changes. */
  onState?: ((state: WorkerState) => void) | undefined;
}

/** A name of environment, never something the command line could read as an option. */
const SAFE_ENVIRONMENT = /^[\p{L}\p{N}_][\p{L}\p{N}_. -]{0,119}$/u;

/** What Qualnexa needs to choose tests: no path of this computer. */
export function describeProject(manifest: ProjectManifest, folder: SharedFolder): SharedProject {
  return {
    id: folder.id,
    name: folder.name,
    runtimes: manifest.runtimes.map(({ source: _source, ...runtime }) => runtime),
    buildTools: manifest.buildTools.map(({ outputDirectory: _directory, ...tool }) => tool),
    frameworks: manifest.frameworks,
    testCatalog: manifest.testCatalog,
    environments: manifest.environments.map(({ source: _source, ...environment }) => environment),
    executionProfiles: [],
    inspectionStatus: manifest.inspectionStatus,
    inspectedAt: manifest.inspectedAt,
  };
}

/** Shares the folders, asks for work and does it, one execution at a time. */
export class RunnerWorker {
  private shared = "";
  private scannedAt = 0;
  private version = -1;

  private readonly finder: ProjectFinder;
  private found: FoundProject[] = [];
  private choosing = false;
  private state: WorkerState = { projects: [] };

  constructor(private readonly options: WorkerOptions) {
    this.finder = new ProjectFinder(options.inspection);
  }

  /** Runs until `signal`, whatever happens to the connection. */
  async run(): Promise<void> {
    const { client, log, signal } = this.options;
    let failures = 0;

    while (!signal.aborted) {
      try {
        await this.share();
        if (failures > 0) log("Connected again.");
        failures = 0;
        const { task, change } = await client.next(signal);
        if (change) this.change(change);
        if (task) await this.execute(task);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof RefusedError && error.status === 401) throw error;
        failures += 1;
        if (failures === 1) log(`Qualnexa cannot be reached: ${messageOf(error)} Trying again.`);
        await this.pause(failures);
      }
    }
  }

  private tell(change: Partial<WorkerState>): void {
    this.state = { ...this.state, ...change };
    this.options.onState?.(this.state);
  }

  private async pause(failures: number): Promise<void> {
    await sleep(Math.min(MAX_WAIT_MS, 1_000 * 2 ** Math.min(failures, 6)), undefined, { signal: this.options.signal }).catch(() => undefined);
  }

  private inspect(folder: SharedFolder): Promise<ProjectManifest> {
    return this.options.inspection.inspect(folder.name, { type: "LOCAL_PATH", location: folder.path });
  }

  /** An administrator chose, in Qualnexa, among the projects that this computer offered. */
  private change(change: ShareChange): void {
    if (change.type === "CHOOSE_FOLDER") {
      // Someone may take minutes: meanwhile it keeps answering.
      void this.chooseFolder(change.id);
      return;
    }
    if (change.type === "TOOLS" || change.type === "READ_TEST") {
      void this.answer(change);
      return;
    }
    if (change.type === "SEND_AGAIN") {
      this.shared = "";
    } else {
      const config = readConfig();
      const project = this.found.find((item) => item.id === change.id);
      if (change.type === "STOP_SHARING") writeConfig({ ...config, folders: config.folders.filter((folder) => folder.id !== change.id) });
      else if (project) writeConfig(withFolder(config, project.path, project.name));
    }
    this.version = -1;
  }

  private async chooseFolder(id: string): Promise<void> {
    if (this.choosing) return;
    this.choosing = true;
    const { client, inspection, log, signal } = this.options;
    let answer: FolderAnswer;
    try {
      const { pickFolder } = this.options;
      if (!pickFolder) throw new Error("This version of the engine cannot open a window to choose a folder.");
      const last = readConfig().folders.at(-1);
      const path = await pickFolder(signal, last && dirname(last.path));
      if (path === undefined) {
        answer = { id, status: "CANCELLED" };
      } else {
        const shared = await shareFolder(path, inspection);
        answer = shared.type === "ONE" ? { id, status: "ADDED", projectId: shared.id } : { id, status: "SEVERAL" };
      }
    } catch (error) {
      log(`The folder could not be added: ${messageOf(error)}`);
      answer = { id, status: "FAILED", message: whyNot(error) };
    }
    this.choosing = false;
    await this.deliver(() => client.folder(answer)).catch(() => undefined);
  }

  /** Reads it at that moment. Only a test that exists in a folder that is shared. */
  private async answer(question: Question): Promise<void> {
    const { client } = this.options;
    let answer: QuestionAnswer;
    try {
      answer = { id: question.id, ...question.type === "TOOLS" ? { tools: await computerTools() } : { source: await this.readTest(question) } };
    } catch (error) {
      answer = { id: question.id, problem: whyNot(error) };
    }
    await this.deliver(() => client.answer(answer)).catch(() => undefined);
  }

  private async readTest({ projectId, testId }: Extract<Question, { type: "READ_TEST" }>): Promise<TestSource> {
    const folder = readConfig().folders.find((item) => item.id === projectId);
    if (!folder) throw new Error("This computer no longer shares the project.");
    const test = (await this.inspect(folder)).testCatalog.containers.flatMap((container) => container.tests).find((item) => item.id === testId);
    if (!test) throw new Error("The test is no longer in the folder. Refresh the page.");
    return readTestSource(folder.path, test);
  }

  /** Tells Qualnexa what can be run here, only when it has changed. */
  async share(force = false): Promise<void> {
    const version = configVersion();
    if (!force && version === this.version && Date.now() - this.scannedAt < RESCAN_MS) return;

    const projects: SharedProject[] = [];
    const { folders, roots } = readConfig();
    for (const folder of folders) {
      try {
        projects.push(describeProject(await this.inspect(folder), folder));
      } catch (error) {
        this.options.log(`${folder.name} cannot be read and is not shared: ${messageOf(error)}`);
      }
    }

    this.found = (await this.finder.find(roots)).filter((item) => !folders.some((folder) => folder.path === item.path));
    const offered = this.found.map(({ id, name, shownPath, frameworks }) => ({ id, name, path: shownPath, frameworks }));

    // The moment it was read is not a change.
    const content = JSON.stringify([projects.map((project) => ({ ...project, inspectedAt: undefined })), offered]);
    if (content !== this.shared) {
      await this.options.client.share(projects, offered);
      this.shared = content;
      this.tell({ projects: projects.map((project) => project.name) });
      this.options.log(projects.length > 0 ? `Sharing: ${projects.map((project) => `${project.name} (${project.testCatalog.testCount} tests)`).join(", ")}.` : "No project is shared yet.");
      if (offered.length > 0) this.options.log(`Can be added from Qualnexa: ${offered.map((item) => item.path).join(", ")}.`);
    }
    this.version = version;
    this.scannedAt = Date.now();
  }

  /** Keeps trying: nothing is lost because the connection failed. Fails when Qualnexa refuses it, or on the way out. */
  private async deliver<T>(send: () => Promise<T>): Promise<T> {
    for (let failures = 1; ; failures += 1) {
      try {
        return await send();
      } catch (error) {
        if (error instanceof RefusedError || this.options.signal.aborted) throw error;
        await this.pause(failures);
      }
    }
  }

  /** The end of an execution, or at least that it ended. Whether Qualnexa confirmed that it has all of it. */
  private async report(executionId: string, report: RunnerResult, files: { name: string; path: string }[]): Promise<boolean> {
    try {
      return await this.deliver(() => this.options.client.result(executionId, report, files));
    } catch (error) {
      this.options.log(`Qualnexa did not accept the result: ${messageOf(error)}`);
      const { startedAt, finishedAt, durationMs } = report;
      await this.deliver(() => this.options.client.result(executionId, { status: "ERROR", startedAt, finishedAt, durationMs, error: `The result could not be sent: ${messageOf(error)}` }, []))
        .catch(() => undefined);
      return false;
    }
  }

  /** One that did not run here: nothing of it is worth keeping. */
  private async refuse(task: RunnerTask, error: string): Promise<void> {
    const now = new Date().toISOString();
    this.options.log(`Could not start: ${error}`);
    await this.report(task.executionId, { status: "ERROR", startedAt: now, finishedAt: now, durationMs: 0, error }, []);
  }

  async execute(task: RunnerTask): Promise<void> {
    const folder = readConfig().folders.find((item) => item.id === task.projectId);
    let directory: string | undefined;
    try {
      forgetOldWork();
      directory = beginWork(task.executionId, folder?.name ?? "");
    } catch (error) {
      return this.refuse(task, messageOf(error));
    }
    if (!directory) return this.refuse(task, "This run had already begun in this computer and it is not repeated. Run it again.");
    return insideDirectory(directory, () => this.executeHere(task, folder));
  }

  private async executeHere(task: RunnerTask, folder: SharedFolder | undefined): Promise<void> {
    const { execution, log } = this.options;
    let job: ExecutionJob;
    let forget = async (): Promise<void> => undefined;

    try {
      if (!folder) throw new Error("This computer no longer shares the project.");
      if (task.environment !== undefined && !SAFE_ENVIRONMENT.test(task.environment)) throw new Error("The name of the environment is not valid.");

      // The code as it is now, and only tests that exist in it: the command is built here.
      const project: ProjectManifest = { ...await this.inspect(folder), id: folder.id };
      const selection = selectionSchema.parse(task.selection);
      // A label ends in the options of the framework: only the ones written in this code.
      if (selection.type === "LABELS" && !selection.labels.every((label) => project.testCatalog.labels.includes(label))) throw new Error("A chosen label no longer exists in the project.");
      const toolVersions = toolVersionsSchema.optional().parse(task.toolVersions);
      forget = await onlyThisRun(project, toolVersions);
      const plan = await prepareExecutionPlan(execution, project, { projectId: project.id, selection, environment: task.environment, toolVersions });
      if (plan.status !== "READY") throw new Error(plan.readiness.filter((check) => check.status === "BLOCKED").map((check) => check.message).join(" "));
      job = (await execution.start(project, plan, "MANUAL")).job;
    } catch (error) {
      await this.refuse(task, messageOf(error));
      undoWork(task.executionId);
      return;
    }

    log(`Running ${folder.name}${task.environment ? ` (${task.environment})` : ""}.`);
    this.tell({ running: folder.name });
    const finished = await this.follow(task, job.id).finally(forget);
    const { files, left } = filesOf(finished);
    if (left.length > 0) log(`Too large to send: ${left.join(", ")}.`);
    const { status, startedAt, finishedAt, durationMs, exitCode, command, result } = finished;
    const error = status === "CANCELLED" && this.options.signal.aborted ? "The runner was stopped on its computer." : finished.error;
    const confirmed = await this.report(task.executionId, { status, startedAt, finishedAt, durationMs, exitCode, command, result, error }, files);
    this.tell({ running: undefined });
    log(`Finished ${folder.name}: ${finished.status}.`);

    if (confirmed && left.length === 0) {
      clearWork(task.executionId);
    } else {
      const path = keepWork(task.executionId, confirmed ? "Some files were too large to send." : "Qualnexa did not confirm the result.");
      log(`Qualnexa does not have all the files of this run. They stay ${KEEP_DAYS} days in ${path}.`);
    }
    await run("DELETE FROM execution_logs WHERE execution_id = ?", job.id);
    await run("DELETE FROM executions WHERE id = ?", job.id);
  }

  /** Sends the output while it runs, until it ends. */
  private async follow(task: RunnerTask, jobId: string): Promise<ExecutionJob> {
    const { client, execution, signal } = this.options;
    // The first line says that it is queued here: Qualnexa already said that.
    let after = 1;
    /** The command it already told; empty while the tools are prepared. */
    let told: string | undefined;
    let stopping = false;

    for (;;) {
      // Read before the entries: a finished execution writes no more of them.
      const job = await getExecutionJobOfAnySpace(jobId);
      if (!job) throw new Error("The execution disappeared.");
      const active = isActiveStatus(job.status);
      const page = await readLogEntries(jobId, after, 5_000);
      const { events, last } = batch(page.entries, after);
      if (job.startedAt && told !== (job.command ?? "")) events.started = { at: job.startedAt, command: job.command ?? "" };

      // Refused: whatever Qualnexa thinks of this execution, it is not worth running.
      const { stop, questions } = await this.deliver(() => client.events(task.executionId, events)).catch(() => ({ stop: true, questions: undefined }));
      for (const question of questions ?? []) void this.answer(question);
      told = events.started?.command ?? told;

      if (active && !stopping && (stop || signal.aborted)) {
        stopping = await execution.requestCancellation(jobId);
      }

      const more = page.hasMore || (page.entries.at(-1)?.seq ?? after) > last;
      after = last;
      if (more) continue;
      if (!active) return job;
      await sleep(this.options.reportEveryMs ?? REPORT_EVERY_MS);
    }
  }
}

function whyNot(error: unknown): string {
  const { code } = error as NodeJS.ErrnoException;
  if (code === "EPERM" || code === "EACCES") return "The computer does not let Qualnexa read that folder. On a Mac, use one outside Desktop, Documents and Downloads.";
  if (error instanceof NoPickerError) return `${error.message} Share the folder from its terminal: npm run runner -- add <folder>`;
  return messageOf(error);
}

function batch(entries: { seq: number; stream: "stdout" | "stderr" | "system"; text: string }[], after: number): { events: RunnerEvents; last: number } {
  const events: RunnerEvents = { from: after, entries: [] };
  let size = 0;
  let last = after;
  for (const entry of entries) {
    const text = entry.text.length > MAX_LINE ? `${entry.text.slice(0, MAX_LINE)}… (line cut)` : entry.text;
    size += text.length;
    if (size > BATCH_CHARS && events.entries.length > 0) break;
    events.entries.push({ stream: entry.stream, text });
    last = entry.seq;
  }
  return { events, last };
}

function filesOf(job: ExecutionJob): { files: { name: string; path: string }[]; left: string[] } {
  const files: { name: string; path: string }[] = [];
  const left: string[] = [];
  let size = 0;
  for (const artifact of job.artifacts) {
    if (size + artifact.sizeBytes > MAX_FILES_BYTES || files.length >= 190) {
      left.push(artifact.name);
      continue;
    }
    size += artifact.sizeBytes;
    files.push({ name: artifact.name, path: join(artifactsDirectoryFor(job.id), artifact.relativePath) });
  }
  return { files, left };
}

export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown problem.";
  const cause = error.cause as { code?: unknown } | undefined;
  return typeof cause?.code === "string" ? `${error.message} (${cause.code}).` : error.message;
}
