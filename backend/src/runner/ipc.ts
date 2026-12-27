import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

import { AgentFolders } from "./agent-folders.js";
import { RefusedError, RunnerClient } from "./client.js";
import { runnerDirectory, serverAddress } from "./config.js";
import type { Inspector } from "./find-projects.js";
import { envelopeSchema, IPC_PROTOCOL, requestSchema, type IpcErrorCode, type IpcEvents, type IpcRequest, type VersionPayload } from "./ipc-protocol.js";
import type { doWork } from "./work-session.js";
import { messageOf, type WorkerState } from "./worker.js";

/** For the run that was going on to be cancelled and told. The Agent waits a little more. */
const END_MS = 7_000;

export interface IpcOptions {
  input: Readable;
  /** Writes a line to the Agent. */
  write: (line: string) => void;
  log: (text: string) => void;
  about: VersionPayload;
  inspection: Inspector;
  /** Makes these the only folders that this process reads as projects. */
  allowOnly: (...roots: string[]) => void;
  work: typeof doWork;
}

/** Answers the Agent until it asks to stop, closes its end, or speaks another version. */
export async function serveAgent(options: IpcOptions): Promise<void> {
  const { input, write, log, about } = options;
  let greeted = false;
  let working: { token: string; server: string; stop: AbortController; ended: Promise<void> } | undefined;

  const send = <T extends keyof IpcEvents>(type: T, payload: IpcEvents[T], replyTo?: string) => {
    write(`${JSON.stringify({ protocolVersion: IPC_PROTOCOL, messageId: randomUUID(), type, timestamp: new Date().toISOString(), replyTo, payload })}\n`);
  };
  const refuse = (code: IpcErrorCode, message: string, replyTo?: string) => send("error", { code, message }, replyTo);
  const folders = new AgentFolders(options.inspection, options.allowOnly, (id) => send("folder.needed", { id }));

  const startWork = ({ server, token, directory }: Extract<IpcRequest, { type: "work.start" }>["payload"]) => {
    const address = serverAddress(server);
    if (working?.token === token && working.server === address) return;
    const before = working;
    before?.stop.abort();

    // Set once: what runs reads its folders from here.
    process.env.QUALNEXA_RUNNER_DIR = directory;
    mkdirSync(runnerDirectory(), { recursive: true, mode: 0o700 });
    const stop = new AbortController();
    const mine = { token, server: address, stop, ended: Promise.resolve() };
    const tell = (state: WorkerState) => { if (working === mine) send("work.state", { status: "WORKING", ...state }); };
    const run = async () => {
      let message: string | undefined;
      try {
        await before?.ended;
        if (stop.signal.aborted) return;
        tell({ projects: [] });
        await options.work({ client: new RunnerClient(address, token), inspection: folders, log, signal: stop.signal, pickFolder: folders.pick, onState: tell });
      } catch (error) {
        // The Agent notices by itself that this computer was disconnected.
        if (!(error instanceof RefusedError)) message = messageOf(error);
        log(`The work ended: ${messageOf(error)}`);
      }
      if (working !== mine) return;
      working = undefined;
      send("work.state", { status: "STOPPED", projects: [], message });
    };
    working = mine;
    mine.ended = run();
  };

  const stopWork = async () => {
    const { stop, ended } = working ?? {};
    stop?.abort();
    await Promise.race([ended, sleep(END_MS, undefined, { ref: false })]);
  };

  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const read = envelopeSchema.safeParse(parse(line));
      if (!read.success) {
        refuse("INVALID_MESSAGE", "The message is not valid.");
        continue;
      }
      const { messageId, protocolVersion, type } = read.data;
      if (protocolVersion !== IPC_PROTOCOL) {
        refuse("PROTOCOL_MISMATCH", `The engine speaks version ${IPC_PROTOCOL} and the Agent version ${protocolVersion}.`, messageId);
        return;
      }
      const request = requestSchema.safeParse(read.data);
      if (!request.success) {
        const known = requestSchema.options.some((option) => option.shape.type.value === type);
        refuse(known ? "INVALID_MESSAGE" : "UNKNOWN_TYPE", known ? `The message ${type} is not valid.` : `The engine does not know ${type}.`, messageId);
        continue;
      }

      if (!greeted && request.data.type !== "hello" && request.data.type !== "shutdown") {
        refuse("NOT_READY", "The first message must be hello.", messageId);
        continue;
      }
      switch (request.data.type) {
        case "hello":
          greeted = true;
          log(`Agent ${request.data.payload.agentVersion} connected.`);
          send("ready", { engineVersion: about.engineVersion }, messageId);
          break;
        case "version":
          send("version", about, messageId);
          break;
        case "work.start":
          try {
            startWork(request.data.payload);
          } catch (error) {
            refuse("CANNOT_WORK", messageOf(error), messageId);
          }
          break;
        case "work.stop":
          // Not awaited: it goes on answering.
          working?.stop.abort();
          break;
        case "folder.chosen":
          folders.chosen(request.data.payload);
          break;
        case "shutdown":
          await stopWork();
          send("shutdown.complete", undefined, messageId);
          return;
      }
    }
  } finally {
    // Also when the Agent died: the run that was going on is cancelled and told.
    await stopWork();
  }
}

function parse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
