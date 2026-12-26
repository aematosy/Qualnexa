/**
 * The runner as a package of its own, with the Node.js it needs inside
 * (`agent/`). It does the same as `npm run runner -- start`.
 */
import { readFileSync } from "node:fs";

import { acceptAnyRoot } from "../config/allowed-roots.js";
import { RUNNER_PROTOCOL } from "../core/runners/protocol.js";
import { start } from "./start.js";
import { messageOf } from "./worker.js";

// The launcher sets aside the options meant for the Node.js of the projects.
const { QUALNEXA_PROJECT_NODE_OPTIONS: projectOptions } = process.env;
if (projectOptions !== undefined) process.env.NODE_OPTIONS = projectOptions;
delete process.env.QUALNEXA_PROJECT_NODE_OPTIONS;

const HELP = `Qualnexa engine: runs the tests of this computer from a published Qualnexa.

  qualnexa-engine start     Work until it is stopped
  qualnexa-engine version   What this package is`;

try {
  switch (process.argv[2]) {
    case "start":
      // It only reads the folders of its own settings.
      acceptAnyRoot();
      await start();
      process.exit();
      break;
    case "version": {
      const packaged = JSON.parse(readFileSync(new URL("../version.json", import.meta.url), "utf8")) as Record<string, unknown>;
      console.log(JSON.stringify({ ...packaged, protocol: RUNNER_PROTOCOL, running: { node: process.versions.node, os: process.platform, arch: process.arch } }, null, 2));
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
