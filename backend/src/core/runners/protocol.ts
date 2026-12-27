import type { ExecutionJob, ExecutionLogStream, ExecutionSelection } from "../execution/model.js";
import type { TestSource } from "../../adapters/source/test-source-reader.js";
import type { ComputerTools } from "../../environment/computer-tools.js";
import type { ProjectManifest } from "../project/model.js";
import type { ToolVersions } from "../project/tool-versions.js";

/**
 * What a published Qualnexa and a connected computer tell each other. The
 * computer always calls. It never receives a command, a path or a file: only
 * which tests of a project it chose to share, and it builds the command. A
 * folder is chosen in a window of the computer, by whoever is in front of it.
 */
export const RUNNER_API = "/api/runner/v1";

/** How long a computer without work waits for it in one request. */
export const NEXT_WAIT_MS = 25_000;

export const MAX_RESULT_BYTES = 50 * 1024 * 1024;
export const MAX_RESULT_FILES = 200;
export const MAX_FOUND = 200;

export interface ConnectAnswer {
  token: string;
  name: string;
}

/** What an Agent understands. Another one is told to update. */
export const DEVICE_PROTOCOL = 1;
/** How often an Agent says that it is there. */
export const HEARTBEAT_MS = 20_000;

/** An Agent as it describes itself. No name of a person, folder or project. */
export interface DeviceDescription {
  /** Made by the Agent the first time. It says which computer it is; it does not prove it. */
  deviceId: string;
  name: string;
  platform: string;
  arch: string;
  agentVersion: string;
  /** Unknown while its engine does not work. */
  engineVersion?: string | undefined;
}

export type PairingState = "PENDING" | "AUTHORIZED" | "DENIED" | "EXPIRED";

export type EngineStatus = "STARTING" | "READY" | "ERROR";

export interface Heartbeat extends DeviceDescription {
  protocol: number;
  engine: EngineStatus;
  /** By the clock of the computer: only for diagnosis. */
  at: string;
}

/** A project as the computer describes it: `id` is its own, and no path leaves it. */
export type SharedProject = Omit<ProjectManifest, "source" | "available">;

/** A project inside a folder that was authorised, not shared yet. */
export interface FoundSummary {
  id: string;
  name: string;
  /** From the authorised folder on. */
  path: string;
  frameworks: string[];
}

/** What a runner understands: 1, only executions; 2, also the changes of `NextAnswer`; 3, also to choose a folder; 4, also to answer a `Question` and to use chosen versions. */
export const RUNNER_PROTOCOL = 4;

/** `id` is one the computer gave: of a project it found, or of one it shares. */
export type ShareChange = { type: "SHARE" | "STOP_SHARING"; id: string } | { type: "SEND_AGAIN" }
  /** Open the window to choose a folder. `id` is of the request. */
  | { type: "CHOOSE_FOLDER"; id: string }
  | Question;

/** Something that someone wants to see now. `id` is of the question; the answer is not kept in the database. */
export type Question = { type: "TOOLS"; id: string }
  /** The text of one test of a project that the computer shares. */
  | { type: "READ_TEST"; id: string; projectId: string; testId: string };

export interface QuestionAnswer {
  id: string;
  tools?: ComputerTools | undefined;
  source?: TestSource | undefined;
  /** Why there is no answer. */
  problem?: string | undefined;
}

/** What came of a CHOOSE_FOLDER. `projectId` is the computer's own, of the project it now shares. */
export interface FolderAnswer {
  id: string;
  status: "ADDED" | "SEVERAL" | "CANCELLED" | "FAILED";
  projectId?: string | undefined;
  message?: string | undefined;
}

export interface NextAnswer {
  task?: RunnerTask | undefined;
  change?: ShareChange | undefined;
}

export interface RunnerTask {
  executionId: string;
  /** The computer's own id of the project. */
  projectId: string;
  selection: ExecutionSelection;
  environment?: string | undefined;
  toolVersions?: ToolVersions | undefined;
}

export interface RunnerEvents {
  /** Present once the process is about to start. */
  started?: { at: string; command: string } | undefined;
  /** Position of the first entry, so a repeated request adds nothing twice. */
  from: number;
  entries: { stream: ExecutionLogStream; text: string }[];
}

/** `stop`: end it. Asked by a person, or Qualnexa already closed the execution. */
export interface EventsAnswer {
  stop: boolean;
  /** What someone asks meanwhile: a computer that runs tests does not call `/next`. */
  questions?: Question[] | undefined;
}

export type RunnerResult = Pick<ExecutionJob, "status" | "startedAt" | "finishedAt" | "durationMs" | "exitCode" | "error" | "command" | "result">;

