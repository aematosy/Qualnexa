/**
 * What the Agent (Tauri) and the engine say to each other: one JSON per line,
 * the Agent to the standard input of the engine and the engine to its standard
 * output. Its log goes to the standard error. See `agent/IPC.md`.
 */
import { z } from "zod";

/** Changes when an earlier Agent or engine would no longer understand the other. */
export const IPC_PROTOCOL = 1;

const envelope = { protocolVersion: z.number().int(), messageId: z.string().min(1).max(100), timestamp: z.iso.datetime() };

/** Read before anything else: another version may write the rest in another way. */
export const envelopeSchema = z.looseObject({ ...envelope, type: z.string().min(1).max(100) });

export const requestSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("hello"), payload: z.object({ agentVersion: z.string().max(100) }) }),
  z.object({ ...envelope, type: z.literal("version") }),
  /** `path` is `root` or a folder inside it; both real, as the system names them. */
  z.object({ ...envelope, type: z.literal("discover"), payload: z.object({ root: z.string().min(1).max(4_096), path: z.string().min(1).max(4_096) }) }),
  z.object({ ...envelope, type: z.literal("shutdown") }),
]);

export type IpcRequest = z.infer<typeof requestSchema>;

export type IpcErrorCode =
  /** The other side speaks another version. The engine ends. */
  | "PROTOCOL_MISMATCH"
  | "INVALID_MESSAGE"
  | "UNKNOWN_TYPE"
  /** Something was asked before `hello`. */
  | "NOT_READY"
  | "BUSY"
  | "FOLDER_NOT_FOUND"
  | "NOT_A_FOLDER"
  /** It is not in the authorised folder, or something in it leads outside. */
  | "FOLDER_NOT_ALLOWED"
  | "NO_FRAMEWORK"
  | "DISCOVERY_FAILED";

export interface VersionPayload {
  engineVersion: string;
  nodeVersion: string;
  os: string;
  arch: string;
}

/** What was found, only what the Agent shows. */
export interface DiscoveredProject {
  name: string;
  path: string;
  frameworks: { id: string; name: string; version?: string | undefined }[];
  runtimes: { type: string; version?: string | undefined }[];
  buildTools: { type: string; version?: string | undefined }[];
  tests: {
    total: number;
    /** By framework, in its own words: 3 Feature, 12 Scenario. */
    groups: { framework: string; container: string; containers: number; test: string; tests: number }[];
  };
}

export interface IpcEvents {
  ready: { engineVersion: string };
  version: VersionPayload;
  "discovery.started": { path: string };
  "discovery.completed": { project: DiscoveredProject };
  error: { code: IpcErrorCode; message: string };
  "shutdown.complete": undefined;
}
