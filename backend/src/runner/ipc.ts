import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

import type { ProjectInspectionService } from "../core/inspection/project-inspection-service.js";
import type { ProjectManifest } from "../core/project/model.js";
import { checkFolder, FolderError } from "./authorized-folder.js";
import { envelopeSchema, IPC_PROTOCOL, requestSchema, type DiscoveredProject, type IpcErrorCode, type IpcEvents, type IpcRequest, type VersionPayload } from "./ipc-protocol.js";

export interface IpcOptions {
  input: Readable;
  /** Writes a line to the Agent. */
  write: (line: string) => void;
  log: (text: string) => void;
  about: VersionPayload;
  inspection: ProjectInspectionService;
  /** Makes these the only folders that this process reads as projects. */
  allowOnly: (root: string) => void;
}

/** Answers the Agent until it asks to stop, closes its end, or speaks another version. */
export async function serveAgent(options: IpcOptions): Promise<void> {
  const { input, write, log, about } = options;
  let greeted = false;
  let discovering = false;

  const send = <T extends keyof IpcEvents>(type: T, payload: IpcEvents[T], replyTo?: string) => {
    write(`${JSON.stringify({ protocolVersion: IPC_PROTOCOL, messageId: randomUUID(), type, timestamp: new Date().toISOString(), replyTo, payload })}\n`);
  };
  const refuse = (code: IpcErrorCode, message: string, replyTo?: string) => send("error", { code, message }, replyTo);

  const discover = async ({ messageId, payload: { root, path } }: Extract<IpcRequest, { type: "discover" }>) => {
    discovering = true;
    try {
      await checkFolder(root, path);
      options.allowOnly(root);
      send("discovery.started", { path }, messageId);
      const project = summaryOf(await options.inspection.inspect(basename(path) || path, { type: "LOCAL_PATH", location: path }), path);
      if (project.frameworks.length === 0) throw new FolderError("NO_FRAMEWORK", "No known test framework was found in this folder.");
      send("discovery.completed", { project }, messageId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown problem.";
      log(`Discovery failed: ${message}`);
      refuse(error instanceof FolderError ? error.code : "DISCOVERY_FAILED", message, messageId);
    } finally {
      discovering = false;
    }
  };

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
      case "discover":
        // Not awaited: it can be asked to stop meanwhile.
        if (discovering) refuse("BUSY", "Another folder is being read.", messageId);
        else void discover(request.data);
        break;
      case "shutdown":
        send("shutdown.complete", undefined, messageId);
        return;
    }
  }
}

function parse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function summaryOf(manifest: ProjectManifest, path: string): DiscoveredProject {
  const { containers, testCount } = manifest.testCatalog;
  return {
    name: manifest.name,
    path,
    frameworks: manifest.frameworks.map(({ id, displayName, version }) => ({ id, name: displayName, version })),
    runtimes: manifest.runtimes.map(({ type, versionConstraint }) => ({ type, version: versionConstraint })),
    buildTools: manifest.buildTools.map(({ type, versionConstraint }) => ({ type, version: versionConstraint })),
    tests: {
      total: testCount,
      groups: manifest.frameworks.map(({ id, displayName, vocabulary }) => {
        const own = containers.filter((container) => container.frameworkId === id);
        return { framework: displayName, container: vocabulary.container, containers: own.length, test: vocabulary.test, tests: own.reduce((total, container) => total + container.tests.length, 0) };
      }),
    },
  };
}
