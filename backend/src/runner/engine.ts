/**
 * The runner as a package of its own, with the Node.js it needs inside
 * (`agent/`). `start` does the same as `npm run runner -- start`; `ipc` is what
 * the Agent of the desktop starts.
 */
import { readFileSync } from "node:fs";

import { createInspectionService } from "../composition.js";
import { acceptAnyRoot, allowOnly } from "../config/allowed-roots.js";
import { RUNNER_PROTOCOL } from "../core/runners/protocol.js";
import { serveAgent } from "./ipc.js";
import { start } from "./start.js";
import { endWithThisProcess } from "./windows-job.js";
import { messageOf } from "./worker.js";

// The launcher sets aside the options meant for the Node.js of the projects.
const { QUALNEXA_PROJECT_NODE_OPTIONS: projectOptions } = process.env;
if (projectOptions !== undefined) process.env.NODE_OPTIONS = projectOptions;
delete process.env.QUALNEXA_PROJECT_NODE_OPTIONS;

const HELP = `Qualnexa engine: runs the tests of this computer from a published Qualnexa.

  qualnexa-engine start     Work until it is stopped
  qualnexa-engine ipc       Answer the Agent, by the standard input and output
  qualnexa-engine version   What this package is`;

const packaged = () => JSON.parse(readFileSync(new URL("../version.json", import.meta.url), "utf8")) as { version: string } & Record<string, unknown>;

try {
  switch (process.argv[2]) {
    case "start":
      // It only reads the folders of its own settings.
      acceptAnyRoot();
      await start();
      process.exit();
      break;
    case "ipc": {
      // The standard output is only for the messages: whatever else is written goes to the log.
      const write = process.stdout.write.bind(process.stdout);
      process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
      // The Agent may have ended: the end of the input says so.
      process.stdout.on("error", () => undefined);
      process.stderr.on("error", () => undefined);
      if (process.platform === "win32") endWithThisProcess();
      await serveAgent({
        input: process.stdin,
        write,
        log: (text) => console.error(`${new Date().toISOString()} ${text}`),
        about: { engineVersion: packaged().version, nodeVersion: process.versions.node, os: process.platform, arch: process.arch },
        inspection: createInspectionService(),
        allowOnly,
      });
      // What was still being read is not waited for; the last message is.
      write("", () => process.exit());
      break;
    }
    case "version": {
      console.log(JSON.stringify({ ...packaged(), protocol: RUNNER_PROTOCOL, running: { node: process.versions.node, os: process.platform, arch: process.arch } }, null, 2));
      break;
    }
    default:
      console.log(HELP);
      process.exitCode = 1;
  }
} catch (error) {
  console.error(messageOf(error));
  process.exit(1);
}
