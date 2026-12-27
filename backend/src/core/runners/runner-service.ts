import { keepWhatFits } from "../storage/keep-what-fits.js";
import { inTurn, LimitReachedError, limitsOf, requireRoomForComputer } from "../workspaces/limits.js";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";

import { artifactsDirectoryFor } from "../../config/artifacts-dir.js";
import type { Role } from "../accounts/account-store.js";
import { closeExecution } from "../execution/close-execution.js";
import { emitExecutionFinished } from "../execution/execution-events.js";
import { appendLogEntries } from "../execution/execution-log-store.js";
import { ExecutionPlanner } from "../execution/execution-planner.js";
import { getExecutionJobOfAnySpace, getLiveExecutionJob, isActiveStatus, listActiveExecutionJobsOfAnySpace, saveExecutionJob } from "../execution/execution-store.js";
import type { ExecutionArtifact, ExecutionJob, ExecutionPlan, ExecutionRequest } from "../execution/model.js";
import { withoutLongLogs } from "../ingestion/ingestion-service.js";
import type { RemoteExecutor } from "../execution/remote-executor.js";
import type { ProjectManifest } from "../project/model.js";
import { getProject, getProjectOfAnySpace, listProjects, saveProject } from "../project/project-store.js";
import { storeExecutionFiles } from "../storage/storage-keeper.js";
import type { TestSource } from "../../adapters/source/test-source-reader.js";
import type { ComputerTools } from "../../environment/computer-tools.js";
import type { WorkspaceId } from "../workspaces/workspace.js";
import { Pairings, type PairingRequest } from "./pairing.js";
import { DEVICE_PROTOCOL, RUNNER_PROTOCOL } from "./protocol.js";
import type { ConnectAnswer, EngineStatus, Heartbeat, PairingState, EventsAnswer, FolderAnswer, FoundSummary, NextAnswer, Question, QuestionAnswer, RunnerEvents, RunnerResult, RunnerTask, ShareChange, SharedProject } from "./protocol.js";
import { allowMembers, connectedDevice, findRunnerByToken, getRunner, getRunnerOfAnySpace, listRunners, registerDevice, registerRunner, revokeRunner, saveLastSeen, updateDevice, type Runner } from "./runner-store.js";

export const CODE_TTL_MS = 10 * 60_000;
/** A computer asks at least this often, with or without work. */
export const ONLINE_MS = 60_000;
const UNDERSTANDS_CHANGES = 2;
const CHOOSES_FOLDERS = 3;
const ANSWERS_QUESTIONS = 4;
/** A person is waiting in front of the page. */
const QUESTION_MS = 25_000;
const TOOLS_MS = 10 * 60_000;
/** More than the computer keeps its window open. */
const CHOICE_MS = 6 * 60_000;
/** Without news for this long, a run in progress is given up. */
export const LOST_MS = 15 * 60_000;

// Without the characters that are confused when read aloud or copied by hand.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** `ERROR`: it is there, but its Agent is of a version that is not understood. */
export type DeviceStatus = "ONLINE" | "OFFLINE" | "REVOKED" | "ERROR";

export interface RunnerInfo extends Omit<Runner, "deviceId" | "workspace"> {
  online: boolean;
  status: DeviceStatus;
  /** Of its engine, while its Agent is there. */
  engine?: EngineStatus | undefined;
  projects: { id: string; name: string }[];
  /** Projects of its authorised folders that can be added. */
  found: FoundSummary[];
  /** It can open a window to choose a folder. */
  choosesFolders: boolean;
  choosing?: FolderChoice | undefined;
}

/** A window to choose a folder that was asked for: `projectId`, of the project that came of it. */
export interface FolderChoice {
  id: string;
  status: "OPEN" | FolderAnswer["status"];
  projectId?: string | undefined;
  message?: string | undefined;
}

const LANGUAGES: Record<string, string> = { JAVA: "Java", PYTHON: "Python", NODE: "Node.js" };

const locationPrefix = (runnerId: string) => `runner:${runnerId}/`;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function runnerIdOf(project: ProjectManifest): string | undefined {
  return /^runner:([^/]+)\//.exec(project.source.location)?.[1];
}

/**
 * The connected computers: what each one shares, the work waiting for it and
 * what it reports. A computer asks for work all day long, so while there is
 * none nothing here reads the database, which can sleep.
 */
export class RunnerService implements RemoteExecutor {
  private readonly planner = new ExecutionPlanner();
  /** Hash of a connection code → who asked for it, and for which space. Short-lived: only in memory. */
  private readonly codes = new Map<string, { workspace: WorkspaceId; createdBy: string; expiresAt: number }>();
  /** Hash of a token → its computer. */
  private readonly known = new Map<string, Runner>();
  private readonly contact = new Map<string, number>();
  /** Also of the ones that said goodbye. In the database, only when they leave. */
  private readonly lastSeen = new Map<string, { at: number; saved: boolean }>();
  /** The last heartbeat of each Agent. */
  private readonly devices = new Map<string, Heartbeat>();
  readonly pairings: Pairings;
  /** How many times a token stopped being valid. */
  private forgotten = 0;
  /** Computers waiting for work: calling it answers them. */
  private readonly waiting = new Map<string, () => void>();
  private readonly stopping = new Set<string>();
  /** What each computer offers. After a restart it is asked again. */
  private readonly found = new Map<string, FoundSummary[]>();
  private readonly changes = new Map<string, ShareChange[]>();
  private readonly protocols = new Map<string, number>();
  private readonly choices = new Map<string, Omit<FolderAnswer, "status"> & { status: FolderChoice["status"]; at: number }>();
  private readonly questions = new Map<string, { runnerId: string; answer: (answer: Omit<QuestionAnswer, "id">) => void }>();
  /** The last that each computer said that it has. */
  private readonly tools = new Map<string, { at: number; report: ComputerTools }>();
  /** Log entries received of each execution. */
  private readonly received = new Map<string, number>();
  private readonly startedPlans = new Map<string, Promise<ExecutionJob>>();
  private readonly startedAt: number;

  constructor(private readonly now: () => number = Date.now) {
    this.startedAt = now();
    this.pairings = new Pairings(now);
  }

  // --- Connecting ---------------------------------------------------------------

  createCode(workspace: WorkspaceId, createdBy: string): { code: string; expiresAt: string } {
    for (const [key, value] of this.codes) if (value.expiresAt <= this.now()) this.codes.delete(key);

    const letters = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    const expiresAt = this.now() + CODE_TTL_MS;
    this.codes.set(hash(letters), { workspace, createdBy, expiresAt });
    return { code: `${letters.slice(0, 4)}-${letters.slice(4)}`, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** Exchanges a code, once, for the token of the computer. */
  async connect(input: { code: string; name: string; platform: string; earlierToken?: string | undefined }): Promise<ConnectAnswer | undefined> {
    const key = hash(input.code.toUpperCase().replace(/[^A-Z0-9]/g, ""));
    const code = this.codes.get(key);
    this.codes.delete(key);
    if (!code || code.expiresAt <= this.now()) return undefined;

    const earlier = input.earlierToken ? await findRunnerByToken(input.earlierToken) : undefined;
    if (earlier?.workspace !== code.workspace) await requireRoomForComputer(code.workspace);
    if (earlier && earlier.workspace !== code.workspace) await this.disconnect(earlier.workspace, earlier.id);
    const { runner, token } = await registerRunner(code.workspace, { ...input, createdBy: code.createdBy });
    this.forget(runner.id);
    return { token, name: runner.name };
  }

  async authenticate(token: string): Promise<Runner | undefined> {
    const key = hash(token);
    let runner = this.known.get(key);
    while (!runner) {
      const before = this.forgotten;
      runner = await findRunnerByToken(token);
      if (!runner) return undefined;
      // One may have been disconnected while it was being looked for: look again.
      if (before !== this.forgotten) runner = undefined;
    }
    this.known.set(key, runner);
    this.contact.set(runner.id, this.now());
    this.lastSeen.set(runner.id, { at: this.now(), saved: false });
    return runner;
  }

  /** Someone allowed the request of an Agent: from now on its token opens the door. */
  async allowPairing(workspace: WorkspaceId, id: string, allowedBy: string): Promise<Runner | PairingState | undefined> {
    return this.pairings.allow(id, (request: PairingRequest) => inTurn(workspace, async () => {
      // A computer is in one space: the one it leaves keeps its history.
      const earlier = await connectedDevice(request.deviceId);
      if (earlier?.workspace !== workspace) await requireRoomForComputer(workspace, request.deviceId);
      if (earlier && earlier.workspace !== workspace) await this.disconnect(earlier.workspace, earlier.id);
      const runner = await registerDevice(workspace, request, allowedBy);
      // The token it had before stops working at once.
      this.forget(runner.id);
      this.devices.delete(runner.id);
      this.choices.delete(runner.id);
      return runner;
    }));
  }

  /** An Agent says that it is there. False when it says that it is another computer. */
  async heartbeat(runner: Runner, beat: Heartbeat): Promise<boolean> {
    if (runner.deviceId !== beat.deviceId) return false;
    this.devices.set(runner.id, beat);
    if (beat.engine === "ERROR") await this.interrupt(runner, `The engine of ${runner.name} stopped while this execution was running.`);
    const changed = (["name", "platform", "arch", "agentVersion"] as const).some((key) => runner[key] !== beat[key])
      || (beat.engineVersion !== undefined && runner.engineVersion !== beat.engineVersion);
    // Most of them say nothing new, and the database can go on sleeping.
    if (changed) {
      await updateDevice(runner.id, beat);
      for (const known of this.known.values()) {
        if (known.id === runner.id) Object.assign(known, { name: beat.name, platform: beat.platform, arch: beat.arch, agentVersion: beat.agentVersion, engineVersion: beat.engineVersion ?? known.engineVersion });
      }
    }
    return true;
  }

  /** It is being closed: there is no need to wait to know it. */
  async goodbye(runner: Runner): Promise<void> {
    await this.interrupt(runner, `Qualnexa Agent was closed on ${runner.name} while this execution was running.`);
    this.contact.delete(runner.id);
    // Its window to choose a folder went with it.
    this.choices.delete(runner.id);
    await this.saveLastSeen();
  }

  /** Keeps when each computer that left was last seen; with `all`, also of the ones that are still there. */
  async saveLastSeen(all = false): Promise<void> {
    for (const [id, seen] of this.lastSeen) {
      if (seen.saved || (!all && this.isOnline(id))) continue;
      await saveLastSeen(id, seen.at);
      seen.saved = true;
    }
  }

  private statusOf(runner: Pick<Runner, "id" | "revokedAt">): DeviceStatus {
    if (runner.revokedAt) return "REVOKED";
    if (!this.isOnline(runner.id)) return "OFFLINE";
    return (this.devices.get(runner.id)?.protocol ?? DEVICE_PROTOCOL) === DEVICE_PROTOCOL ? "ONLINE" : "ERROR";
  }

  /** Whether the token was already seen, without asking the database. */
  knows(token: string): boolean {
    return this.known.has(hash(token));
  }

  private forget(runnerId: string): void {
    this.forgotten += 1;
    for (const [key, runner] of this.known) if (runner.id === runnerId) this.known.delete(key);
    this.waiting.get(runnerId)?.();
  }

  isOnline(runnerId: string): boolean {
    return this.waiting.has(runnerId) || this.now() - (this.contact.get(runnerId) ?? 0) < ONLINE_MS;
  }

  // --- Managing them ------------------------------------------------------------

  /** Whether a computer is connected to that space. */
  async isOf(workspace: WorkspaceId, id: string): Promise<boolean> {
    return await getRunner(workspace, id) !== undefined;
  }

  /** `withRevoked`: also the Agents that were disconnected. */
  async list(workspace: WorkspaceId, withRevoked = false): Promise<RunnerInfo[]> {
    const projects = await listProjects(workspace);
    return (await listRunners(workspace, withRevoked)).map(({ deviceId: _own, workspace: _space, ...runner }) => ({
      ...runner,
      online: this.isOnline(runner.id),
      status: this.statusOf(runner),
      engine: this.isOnline(runner.id) ? this.devices.get(runner.id)?.engine : undefined,
      lastSeenAt: this.seenAt(runner),
      projects: projects
        .filter((project) => runnerIdOf(project) === runner.id && project.available !== false)
        .map((project) => ({ id: project.id, name: project.name })),
      found: this.found.get(runner.id) ?? [],
      choosesFolders: (this.protocols.get(runner.id) ?? 0) >= CHOOSES_FOLDERS,
      choosing: this.choiceOf(runner.id, projects),
    }));
  }

  private seenAt(runner: Pick<Runner, "id" | "lastSeenAt">): string | undefined {
    const seen = this.lastSeen.get(runner.id);
    return seen ? new Date(seen.at).toISOString() : runner.lastSeenAt;
  }

  async allowMembers(workspace: WorkspaceId, id: string, allowed: boolean): Promise<Runner | undefined> {
    return allowMembers(workspace, id, allowed);
  }

  /** Asks the computer to share one of the projects it offered. False when it cannot be asked now. */
  share(id: string, foundId: string): boolean {
    if (!this.isOnline(id) || !this.found.get(id)?.some((item) => item.id === foundId)) return false;
    this.askFor(id, { type: "SHARE", id: foundId });
    return true;
  }

  async stopSharing(workspace: WorkspaceId, id: string, projectId: string): Promise<boolean> {
    const project = await getProject(workspace, projectId);
    if (!project || runnerIdOf(project) !== id || !this.isOnline(id)) return false;
    this.askFor(id, { type: "STOP_SHARING", id: project.source.location.slice(locationPrefix(id).length) });
    return true;
  }

  private choiceOf(id: string, projects: ProjectManifest[]): FolderChoice | undefined {
    const choice = this.choices.get(id);
    if (!choice) return undefined;
    const lost = choice.status === "OPEN" && this.now() - choice.at >= CHOICE_MS;
    const location = `${locationPrefix(id)}${choice.projectId}`;
    return {
      id: choice.id, status: lost ? "CANCELLED" : choice.status, message: choice.message,
      projectId: choice.projectId && projects.find((project) => project.source.location === location && project.available !== false)?.id,
    };
  }

  /** Opens, on the computer, its window to choose a folder. Says why when it cannot. */
  chooseFolder(id: string): { id: string } | { problem: string } {
    const engine = this.devices.get(id)?.engine;
    if (!this.isOnline(id)) return { problem: "That computer is off or asleep. Turn it on and try again." };
    if (engine === "ERROR") return { problem: "The engine of that computer is not running. Open Qualnexa Agent on it and press Retry." };
    if (engine && !this.protocols.has(id)) return { problem: "That computer is getting ready. Try again in a few seconds, or update its Qualnexa Agent." };
    if ((this.protocols.get(id) ?? 0) < CHOOSES_FOLDERS) return { problem: "Update Qualnexa on that computer and connect it again to choose folders from here." };
    if (this.activeOf(id).some((job) => job.status === "RUNNING")) return { problem: "That computer is running tests. Choose the folder when it finishes." };

    const open = this.choices.get(id);
    if (open?.status === "OPEN" && this.now() - open.at < CHOICE_MS) return { id: open.id };
    const choice = { id: randomUUID(), status: "OPEN" as const, at: this.now() };
    this.choices.set(id, choice);
    this.askFor(id, { type: "CHOOSE_FOLDER", id: choice.id });
    return { id: choice.id };
  }

  // --- What is asked to them ----------------------------------------------------

  private async ask(id: string, question: (id: string) => Question): Promise<Omit<QuestionAnswer, "id">> {
    if (!this.isOnline(id)) return { problem: "That computer is off or asleep. Turn it on and try again." };
    const protocol = this.protocols.get(id);
    if (protocol === undefined) return { problem: "That computer is getting ready. Try again in a few seconds." };
    if (protocol < ANSWERS_QUESTIONS) return { problem: "Update Qualnexa Agent on that computer to see this." };

    const key = randomUUID();
    let timer: NodeJS.Timeout | undefined;
    try {
      return await new Promise((resolve) => {
        this.questions.set(key, { runnerId: id, answer: resolve });
        timer = setTimeout(() => resolve({ problem: "The computer did not answer. Try again." }), QUESTION_MS);
        this.askFor(id, question(key));
      });
    } finally {
      clearTimeout(timer);
      this.questions.delete(key);
      const left = this.changes.get(id)?.filter((change) => !("id" in change) || change.id !== key);
      if (left) this.changes.set(id, left);
    }
  }

  answered(runner: Runner, { id, ...answer }: QuestionAnswer): void {
    const question = this.questions.get(id);
    if (question?.runnerId === runner.id) question.answer(answer);
  }

  /** What it has to run tests; the last that it said, while it cannot be asked. */
  async toolsOf(id: string, again = false): Promise<{ tools?: ComputerTools | undefined; problem?: string | undefined }> {
    const last = this.tools.get(id);
    if (last && !again && this.now() - last.at < TOOLS_MS) return { tools: last.report };
    const { tools, problem } = await this.ask(id, (key) => ({ type: "TOOLS", id: key }));
    if (!tools) return last ? { tools: last.report } : { problem };
    this.tools.set(id, { at: this.now(), report: tools });
    return { tools };
  }

  /** The text of a test, read now from its folder. It is not kept here. */
  async readTest(project: ProjectManifest, testId: string): Promise<{ source?: TestSource | undefined; problem?: string | undefined }> {
    const id = runnerIdOf(project);
    if (!id || project.available === false) return { problem: "Its computer no longer shares this project." };
    const projectId = project.source.location.slice(locationPrefix(id).length);
    return this.ask(id, (key) => ({ type: "READ_TEST", id: key, projectId, testId }));
  }

  folderChosen(runner: Runner, answer: FolderAnswer): void {
    const choice = this.choices.get(runner.id);
    if (choice?.id !== answer.id) return;
    this.choices.set(runner.id, { ...answer, at: choice.at });
    if (answer.status === "ADDED" || answer.status === "SEVERAL") this.askFor(runner.id, { type: "SEND_AGAIN" });
  }

  private askFor(id: string, change: ShareChange): void {
    this.changes.set(id, [...this.changes.get(id) ?? [], change]);
    this.waiting.get(id)?.();
  }

  /** Its token stops working, and what it had pending ends. Its projects keep their history. */
  async disconnect(workspace: WorkspaceId, id: string): Promise<boolean> {
    if (!await getRunner(workspace, id) || !await revokeRunner(id)) return false;
    this.forget(id);
    this.contact.delete(id);
    this.devices.delete(id);
    await this.saveLastSeen();
    this.found.delete(id);
    this.changes.delete(id);
    this.choices.delete(id);
    this.tools.delete(id);
    this.protocols.delete(id);

    for (const job of this.activeOf(id)) await this.close(job, "CANCELLED", "The computer was disconnected.");
    for (const project of await listProjects(workspace)) {
      if (runnerIdOf(project) === id) await saveProject(workspace, { ...project, available: false });
    }
    return true;
  }

  /** What the computer shares now. What it no longer shares keeps its history but does not run. */
  async syncProjects(runner: Runner, shared: SharedProject[], found: FoundSummary[] = []): Promise<void> {
    this.found.set(runner.id, found);
    const locations = new Set<string>();
    const stored = (await listProjects(runner.workspace)).filter((project) => runnerIdOf(project) === runner.id);

    for (const project of shared) {
      const location = `${locationPrefix(runner.id)}${project.id}`;
      locations.add(location);
      // The id of the computer is only part of the location: here each project gets its own.
      try {
        await saveProject(runner.workspace, { ...project, id: randomUUID(), source: { type: "RUNNER", location, provider: runner.name } });
      } catch (error) {
        // Whoever adds one is told before; the others of this computer go on.
        if (!(error instanceof LimitReachedError)) throw error;
      }
    }

    for (const project of stored) {
      if (!locations.has(project.source.location) && project.available !== false) await saveProject(runner.workspace, { ...project, available: false });
    }
  }

  // --- Running --------------------------------------------------------------------

  async mayRun(project: ProjectManifest, role: Role | undefined): Promise<boolean> {
    if (role === "ADMIN") return true;
    const id = runnerIdOf(project);
    return role !== undefined && id !== undefined && (await getRunnerOfAnySpace(id))?.membersCanRun === true;
  }

  async plan(project: ProjectManifest, request: ExecutionRequest): Promise<ExecutionPlan> {
    const plan = this.planner.createPlan(project, request);
    const id = runnerIdOf(project);
    const runner = id ? await getRunnerOfAnySpace(id) : undefined;

    if (!runner) {
      plan.readiness.push({ id: "computer", label: "Computer", status: "BLOCKED", message: "Its computer is no longer connected." });
      plan.status = "BLOCKED";
    } else if (this.isOnline(runner.id) && this.devices.get(runner.id)?.engine === "ERROR") {
      plan.readiness.push({ id: "computer", label: "Computer", status: "WARNING", message: `The engine of ${runner.name} is not running: press Retry in its Qualnexa Agent. The run waits until then.` });
    } else if (this.isOnline(runner.id)) {
      plan.readiness.push({ id: "computer", label: "Computer", status: "PASS", message: `${runner.name} is connected.` });
    } else {
      plan.readiness.push({ id: "computer", label: "Computer", status: "WARNING", message: `${runner.name} is off or asleep: the run waits until it is back.` });
    }
    const chosen = Object.entries(plan.toolVersions ?? {});
    if (runner && chosen.length > 0) {
      const names = chosen.map(([type, version]) => `${LANGUAGES[type] ?? type} ${version}`).join(", ");
      if ((this.protocols.get(runner.id) ?? ANSWERS_QUESTIONS) < ANSWERS_QUESTIONS) {
        plan.readiness.push({ id: "tool-versions", label: "Versions", status: "BLOCKED", message: `Update Qualnexa Agent on ${runner.name} to choose versions.` });
        plan.status = "BLOCKED";
      } else {
        plan.readiness.push({ id: "tool-versions", label: "Versions", status: "PASS", message: `${names}, only for this run. If ${runner.name} does not have it, it is downloaded apart and removed at the end.` });
      }
    }
    return plan;
  }

  /** Leaves the execution waiting for its computer. The same plan again returns the same execution. */
  async start(project: ProjectManifest, plan: ExecutionPlan): Promise<{ job: ExecutionJob; created: boolean }> {
    const earlier = this.startedPlans.get(plan.id);
    if (earlier) {
      const { id } = await earlier;
      return { job: await getExecutionJobOfAnySpace(id) ?? await earlier, created: false };
    }

    const creating = this.createJob(project, plan);
    this.startedPlans.set(plan.id, creating);
    try {
      const job = await creating;
      if (job.runner) this.waiting.get(job.runner.id)?.();
      return { job, created: true };
    } catch (error) {
      this.startedPlans.delete(plan.id);
      throw error;
    }
  }

  private async createJob(project: ProjectManifest, plan: ExecutionPlan): Promise<ExecutionJob> {
    const id = runnerIdOf(project);
    const runner = id ? await getRunnerOfAnySpace(id) : undefined;
    if (!runner) throw new Error("The computer of this project is no longer connected.");

    const job: ExecutionJob = {
      id: randomUUID(),
      planId: plan.id,
      projectId: project.id,
      projectName: project.name,
      frameworks: project.frameworks.map((framework) => framework.displayName),
      environment: plan.environment,
      toolVersions: plan.toolVersions,
      runner: { id: runner.id, name: runner.name },
      selection: plan.selection,
      plannedTestCount: plan.testCount,
      lifecycleStatus: "QUEUED",
      status: "QUEUED",
      trigger: "MANUAL",
      artifacts: [],
    };
    this.log(job.id, this.isOnline(runner.id) ? `Sent to ${runner.name}.` : `Waiting for ${runner.name}, which is off or asleep.`);
    return saveExecutionJob(job);
  }

  async cancel(job: ExecutionJob): Promise<void> {
    const live = getLiveExecutionJob(job.id);
    if (!live || !isActiveStatus(live.status) || !live.runner) return;

    if (live.status === "RUNNING" && this.isOnline(live.runner.id)) {
      if (!this.stopping.has(live.id)) this.log(live.id, "Cancellation requested; the computer is stopping the process.");
      this.stopping.add(live.id);
      return;
    }
    await this.close(live, "CANCELLED", "Execution was stopped by the user.");
  }

  private activeOf(runnerId: string): ExecutionJob[] {
    return listActiveExecutionJobsOfAnySpace().filter((job) => job.runner?.id === runnerId);
  }

  private log(executionId: string, text: string): void {
    appendLogEntries(executionId, [{ stream: "system", text }]);
  }

  private async close(job: ExecutionJob, status: "CANCELLED" | "ERROR", error: string): Promise<void> {
    this.stopping.delete(job.id);
    this.received.delete(job.id);
    await closeExecution(job, status, error, this.now());
  }

  /** What was running there no longer is. What is waiting keeps waiting. */
  private async interrupt(runner: Runner, error: string): Promise<void> {
    for (const job of this.activeOf(runner.id)) if (job.status === "RUNNING") await this.close(job, "ERROR", error);
  }

  /** Gives up the runs of computers that went silent. What is still waiting keeps waiting. */
  async finishLost(): Promise<void> {
    await this.saveLastSeen();
    for (const job of listActiveExecutionJobsOfAnySpace()) {
      if (!job.runner || job.status !== "RUNNING" || this.waiting.has(job.runner.id)) continue;
      const last = this.contact.get(job.runner.id) ?? this.startedAt;
      if (this.now() - last >= LOST_MS) await this.close(job, "ERROR", `No news from ${job.runner.name} for ${LOST_MS / 60_000} minutes.`);
    }
  }

  // --- What the computer calls ------------------------------------------------------

  /**
   * What the computer has to do now; waits for it up to `waitMs`. One that
   * was not updated (an earlier `protocol`) only receives what it understands.
   */
  async next(runner: Runner, waitMs: number, closed?: AbortSignal, protocol: number = RUNNER_PROTOCOL): Promise<NextAnswer> {
    this.protocols.set(runner.id, protocol);
    const understandsChanges = protocol >= UNDERSTANDS_CHANGES;
    // It does one thing at a time and reports it before asking again.
    await this.interrupt(runner, `${runner.name} stopped while this execution was running.`);

    const first = await this.firstOf(runner, understandsChanges);
    if (closed?.aborted) {
      this.contact.delete(runner.id);
      return {};
    }
    if (first.task || first.change || waitMs <= 0) return first;

    this.waiting.get(runner.id)?.();
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        closed?.removeEventListener("abort", done);
        if (this.waiting.get(runner.id) === done) this.waiting.delete(runner.id);
        // It hung up while waiting: it was turned off, or lost the network.
        if (closed?.aborted) this.contact.delete(runner.id);
        else this.contact.set(runner.id, this.now());
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      this.waiting.set(runner.id, done);
      closed?.addEventListener("abort", done);
    });
    return closed?.aborted ? {} : this.firstOf(runner, understandsChanges);
  }

  private async firstOf(runner: Runner, understandsChanges: boolean): Promise<NextAnswer> {
    if (understandsChanges) {
      if (!this.found.has(runner.id)) return { change: { type: "SEND_AGAIN" } };
      const change = this.changes.get(runner.id)?.shift();
      if (change) return { change };
    }
    return { task: await this.firstTask(runner) };
  }

  /** Answers every computer that is waiting, before this server stops. */
  releaseAll(): void {
    for (const release of [...this.waiting.values()]) release();
  }

  private async firstTask(runner: Runner): Promise<RunnerTask | undefined> {
    for (const job of this.activeOf(runner.id)) {
      if (job.status !== "QUEUED") continue;
      const project = await getProjectOfAnySpace(job.projectId);
      const prefix = locationPrefix(runner.id);
      if (project?.source.location.startsWith(prefix) && project.available !== false) {
        return { executionId: job.id, projectId: project.source.location.slice(prefix.length), selection: job.selection ?? { type: "ALL" }, environment: job.environment, toolVersions: job.toolVersions };
      }
      await this.close(job, "ERROR", `${runner.name} no longer shares this project.`);
    }
    return undefined;
  }

  /** Start and output of a run. Tells the computer whether to stop it. */
  async events(runner: Runner, executionId: string, events: RunnerEvents): Promise<EventsAnswer> {
    const job = getLiveExecutionJob(executionId);
    if (!job || job.runner?.id !== runner.id || !isActiveStatus(job.status)) return { stop: true };

    const have = this.received.get(executionId) ?? events.from;
    appendLogEntries(executionId, events.entries.slice(Math.max(0, have - events.from)), undefined, (await limitsOf(runner.workspace))?.logSize);
    this.received.set(executionId, Math.max(have, events.from + events.entries.length));

    if (events.started && job.status === "QUEUED") {
      await saveExecutionJob({ ...job, status: "RUNNING", startedAt: events.started.at, command: events.started.command });
    } else if (events.started?.command && !job.command) {
      // It was preparing its tools until now.
      await saveExecutionJob({ ...job, command: events.started.command });
    }
    const waiting = this.changes.get(runner.id) ?? [];
    const questions = waiting.filter((change) => change.type === "TOOLS" || change.type === "READ_TEST");
    if (questions.length > 0) this.changes.set(runner.id, waiting.filter((change) => !(questions as ShareChange[]).includes(change)));
    return { stop: this.stopping.has(executionId), ...questions.length > 0 ? { questions } : {} };
  }

  /** Whether the computer may still report this execution. */
  awaits(runner: Runner, executionId: string): boolean {
    const job = getLiveExecutionJob(executionId);
    return job?.runner?.id === runner.id && isActiveStatus(job.status);
  }

  /** The end of a run. Its files are already in the artifacts directory of the execution. */
  async finish(runner: Runner, executionId: string, report: RunnerResult, artifacts: ExecutionArtifact[]): Promise<ExecutionJob | undefined> {
    const job = getLiveExecutionJob(executionId);
    if (!job || job.runner?.id !== runner.id || !isActiveStatus(job.status)) {
      await rm(artifactsDirectoryFor(executionId), { recursive: true, force: true });
      return undefined;
    }

    const kept = await keepWhatFits(runner.workspace, executionId, artifacts);
    const finished = await saveExecutionJob({
      ...job,
      status: report.status,
      startedAt: report.startedAt ?? job.startedAt,
      finishedAt: report.finishedAt ?? new Date(this.now()).toISOString(),
      durationMs: report.durationMs,
      exitCode: report.exitCode,
      error: report.error,
      command: report.command ?? job.command,
      result: report.result && withoutLongLogs(report.result),
      artifacts: kept,
    });
    this.stopping.delete(executionId);
    this.received.delete(executionId);

    // The disk of the server may not survive a deploy: the computer waits for its files.
    await storeExecutionFiles(finished);
    emitExecutionFinished(finished);
    return finished;
  }
}
