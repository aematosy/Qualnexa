import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

import semver from "semver";

import { toolsDirectory } from "../../config/tools-dir.js";
import type { EnvironmentPreparer, PreparationContext, PreparedEnvironment } from "../../core/execution/contracts.js";
import type { ExecutionPlan } from "../../core/execution/model.js";
import type { BuildToolDescriptor, ProjectManifest } from "../../core/project/model.js";
import { findExecutable } from "../../environment/find-executable.js";
import { nodeFolderFor } from "../../environment/installed-runtimes.js";
import { probeCommand } from "../../environment/tool-probe.js";
import { installNode } from "../../environment/toolchain/tools.js";
import { COMMANDS } from "../frameworks/command-framework-adapter.js";
import { browsersOf } from "./playwright-browsers.js";

const isWindows = process.platform === "win32";
const CONFIGURATIONS = ["ts", "js", "mjs", "cjs", "mts", "cts"].map((extension) => `playwright.config.${extension}`);

/** The program of each tool: when it is there, so are the dependencies of the project. */
const PROGRAMS: Record<string, string> = {
  playwright: "playwright", cypress: "cypress", webdriverio: "wdio", jest: "jest", vitest: "vitest", mocha: "mocha", cucumber: "cucumber-js", [COMMANDS]: "",
};

/** Node.js in the version of the project, its dependencies and the browsers it uses. */
export class NodeEnvironmentPreparer implements EnvironmentPreparer {
  async prepare(project: ProjectManifest, _plan: ExecutionPlan, context: PreparationContext): Promise<PreparedEnvironment | undefined> {
    const tool = project.buildTools.find((item) => ["NPM", "PNPM", "YARN"].includes(item.type.toUpperCase()));
    if (!tool) return undefined;

    const folder = project.source.location;
    const path = await this.node(project, context);
    const environment = () => ({ PATH: [...path, process.env.PATH ?? ""].join(delimiter) });

    const manager = tool.type.toLowerCase();
    if (manager !== "npm" && !findExecutable(manager, environment().PATH)) path.push(await this.manager(manager, tool, environment(), context));

    if (context.customCommand || project.frameworks.every((item) => !(item.id in PROGRAMS))) return { path };
    const uses = (id: string) => project.frameworks.some((item) => item.id === id);
    const program = project.frameworks.map((item) => PROGRAMS[item.id]).find((name) => name !== undefined) ?? "";
    // Of a project with only commands it is not known what they need.
    if (uses(COMMANDS) && !existsSync(join(folder, "package.json"))) return { path };

    if (!hasProgram(folder, program)) {
      context.log("Installing the dependencies of the project.");
      await context.run({ ...installCommand(manager, folder), workingDirectory: folder, environment: environment() });
    }

    const [executable, prefix]: [string, string[]] = manager === "npm" ? ["npx", ["--no-install"]] : [manager, [manager === "yarn" ? "run" : "exec"]];
    // They answer at once when they have what they need.
    const installs = [
      ...(uses("playwright") ? [["playwright", "install", ...await browsersOf(folder, CONFIGURATIONS)]] : []),
      ...(uses("cypress") ? [["cypress", "install"]] : []),
    ];
    for (const install of installs) {
      try {
        await context.run({ executable, arguments: [...prefix, ...install], workingDirectory: folder, environment: environment() });
      } catch {
        context.signal.throwIfAborted();
        context.log(`The browsers of ${install[0] === "cypress" ? "Cypress" : "Playwright"} could not be checked. Running anyway.`);
      }
    }
    return { path };
  }

  /** Nothing to add when the installed one is good for the project. */
  private async node(project: ProjectManifest, context: PreparationContext): Promise<string[]> {
    const declared = project.runtimes.find((item) => item.type === "NODE")?.versionConstraint?.trim() ?? "";
    // Names such as "lts/*" or "node" ask for any recent one.
    const range = semver.validRange(declared) ?? "*";
    const installed = findExecutable("node") ? semver.coerce((await probeCommand("node", ["--version"], /v([\w.-]+)/)).version) : null;
    if (installed && semver.satisfies(installed, range)) return [];

    const other = await nodeFolderFor(range);
    if (other) {
      context.log(`Using the Node.js ${other.version} of this computer.`);
      return [other.folder];
    }
    if (installed) context.log(`Node.js ${declared} is needed and this computer has ${installed.version}.`);
    try {
      return [await installNode(range, context)];
    } catch (error) {
      context.signal.throwIfAborted();
      if (!installed) throw error;
      context.log(`${error instanceof Error ? error.message : "It could not be downloaded."} Using ${installed.version}.`);
      return [];
    }
  }

  /** pnpm or Yarn, in a folder of Qualnexa. */
  private async manager(name: string, tool: BuildToolDescriptor, environment: Record<string, string>, context: PreparationContext): Promise<string> {
    const wanted = semver.coerce(tool.versionConstraint)?.version;
    // From version 2 on, Yarn is published under another name.
    const modern = name === "yarn" && wanted !== undefined && semver.major(wanted) >= 2;
    const target = join(toolsDirectory(), `${name}-${wanted ?? "latest"}`);
    const bin = isWindows ? target : join(target, "bin");
    if (!findExecutable(name, bin)) {
      context.log(`Installing ${name}${wanted ? ` ${wanted}` : ""}.`);
      await context.run({
        executable: "npm", arguments: ["install", "--global", "--prefix", target, "--no-audit", "--no-fund", `${modern ? "@yarnpkg/cli-dist" : name}@${wanted ?? "latest"}`],
        workingDirectory: dirname(toolsDirectory()), environment,
      });
    }
    return bin;
  }
}

/** Also from a folder above, as in a repository with several packages. */
function hasProgram(folder: string, program: string): boolean {
  for (let current = folder; ; current = dirname(current)) {
    if (existsSync(join(current, "node_modules", ...(program ? [".bin", isWindows ? `${program}.cmd` : program] : [])))) return true;
    if (dirname(current) === current) return false;
  }
}

/** Installs what the project fixed, without changing its files. */
function installCommand(manager: string, folder: string): { executable: string; arguments: string[] } {
  const fixed = (file: string) => existsSync(join(folder, file));
  if (manager === "pnpm") return { executable: "pnpm", arguments: ["install", "--prod=false", fixed("pnpm-lock.yaml") ? "--frozen-lockfile" : "--no-lockfile"] };
  if (manager === "yarn") return { executable: "yarn", arguments: ["install", ...(fixed(".yarnrc.yml") ? ["--immutable"] : ["--production=false", fixed("yarn.lock") ? "--frozen-lockfile" : "--no-lockfile"])] };
  return { executable: "npm", arguments: ["install", "--no-save", "--include=dev", "--no-audit", "--no-fund"] };
}
