/**
 * What the Agent (Tauri) and the engine say to each other: one JSON per line,
 * the Agent to the standard input of the engine and the engine to its standard
 * output. Its log goes to the standard error. See `agent/IPC.md`.
 */
import { z } from "zod";

/** Changes when an earlier Agent or engine would no longer understand the other. */
export const IPC_PROTOCOL = 2;

const envelope = { protocolVersion: z.number().int(), messageId: z.string().min(1).max(100), timestamp: z.iso.datetime() };

/** Read before anything else: another version may write the rest in another way. */
export const envelopeSchema = z.looseObject({ ...envelope, type: z.string().min(1).max(100) });

export const requestSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("hello"), payload: z.object({ agentVersion: z.string().max(100) }) }),
  z.object({ ...envelope, type: z.literal("version") }),
  /**
   * Do the work that Qualnexa sends. `directory` is where the engine keeps its
   * settings and what it runs. The token is only kept in memory.
   */
  z.object({ ...envelope, type: z.literal("work.start"), payload: z.object({ server: z.string().min(1).max(2_000), token: z.string().min(1).max(200), directory: z.string().min(1).max(4_096) }) }),
  z.object({ ...envelope, type: z.literal("work.stop") }),
  /** The answer to `folder.needed`. Without `path`, the person closed the window, or `problem` says why there is none. */
  z.object({ ...envelope, type: z.literal("folder.chosen"), payload: z.object({ id: z.string().min(1).max(100), path: z.string().min(1).max(4_096).optional(), problem: z.string().max(1_000).optional() }) }),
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
  /** `work.start` with an address or a folder that cannot be used. */
  | "CANNOT_WORK";

export interface VersionPayload {
  engineVersion: string;
  nodeVersion: string;
  os: string;
  arch: string;
}

/** `STOPPED` with a message: it could not go on, and it does not try again by itself. */
export interface WorkState {
  status: "WORKING" | "STOPPED";
  projects: string[];
  running?: string | undefined;
  message?: string | undefined;
}

export interface IpcEvents {
  ready: { engineVersion: string };
  version: VersionPayload;
  /** Each time it changes; nobody asks for it. */
  "work.state": WorkState;
  /** Open the window to choose a folder: someone asked for it in Qualnexa. */
  "folder.needed": { id: string };
  error: { code: IpcErrorCode; message: string };
  "shutdown.complete": undefined;
}
