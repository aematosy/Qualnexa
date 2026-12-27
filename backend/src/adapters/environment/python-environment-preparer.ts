import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, delimiter, dirname, join } from "node:path";

import semver from "semver";

import { toolsDirectory } from "../../config/tools-dir.js";
import type { EnvironmentPreparer, PreparationContext, PreparedEnvironment } from "../../core/execution/contracts.js";
import type { ExecutionPlan } from "../../core/execution/model.js";
import type { ProjectManifest } from "../../core/project/model.js";
import { ONLY_THIS_RUN } from "../../environment/toolchain/only-this-run.js";
import { pythonProgramFor } from "../../environment/installed-runtimes.js";
import { probeCommand } from "../../environment/tool-probe.js";
import { installUv } from "../../environment/toolchain/tools.js";
import { resolvePythonInterpreter } from "../execution/python/python-build-command-adapter.js";
import { PYTEST_FRAMEWORK_ID } from "../execution/python/python-execution-recipe-provider.js";
import { COMMANDS } from "../frameworks/command-framework-adapter.js";
import { browsersOf } from "./playwright-browsers.js";

/** For projects that name none: recent, and with packages already built for it. */
const DEFAULT_PYTHON = "3.13";
const REQUIREMENTS = /^(requirements([-_.](dev|test|tests|testing))?|(dev|test)[-_]requirements)\.txt$/i;
const DEFINITIONS = ["pyproject.toml", "uv.lock", "poetry.lock", "setup.py", "setup.cfg", ".python-version"];
const CONFIGURATIONS = ["pytest.ini", "pyproject.toml", "tox.ini", "setup.cfg", "conftest.py"];

/** What is installed for each one when the project forgot to say it. */
const PACKAGES: Record<string, string> = { robot: "robotframework" };

/** The module with which its tests are run. */
function moduleOf(project: ProjectManifest): string | undefined {
  if (project.frameworks.some((item) => item.id === PYTEST_FRAMEWORK_ID)) return "pytest";
  if (!project.frameworks.some((item) => item.id === COMMANDS)) return undefined;
  const command = project.testCatalog.containers.flatMap((container) => container.tests).find((test) => test.id.startsWith("python -m "))?.id;
  return command?.split(" ")[2];
}

/** An environment of its own per project, outside its folder, with its Python and its packages. */
export class PythonEnvironmentPreparer implements EnvironmentPreparer {
  async prepare(project: ProjectManifest, _plan: ExecutionPlan, context: PreparationContext): Promise<PreparedEnvironment | undefined> {
    if (context.customCommand) return undefined;
    const module = moduleOf(project);
    if (!module) return undefined;

    const folder = project.source.location;
    const files = await readdir(folder);
    const requirements = files.filter((name) => REQUIREMENTS.test(name)).sort();
    const definitions = files.filter((name) => DEFINITIONS.includes(name)).sort();

    // The environment of its team, or the Python of the computer when the project does not say what it needs.
    const own = resolvePythonInterpreter(folder);
    const usable = own.startsWith(folder) || (requirements.length === 0 && definitions.length === 0);
    const chosen = chosenPython(project);
    if (!chosen && usable && await canImport(own, module, folder)) return undefined;

    try {
      return await this.environment(project, module, requirements, definitions, context);
    } catch (error) {
      context.signal.throwIfAborted();
      if (chosen || !await canImport(own, module, folder)) throw error;
      context.log(`${error instanceof Error ? error.message : "The packages could not be installed."} Using the Python of this computer.`);
      return undefined;
    }
  }

  private async environment(project: ProjectManifest, module: string, requirements: string[], definitions: string[], context: PreparationContext): Promise<PreparedEnvironment> {
    const folder = project.source.location;
    const root = toolsDirectory();
    const chosen = chosenPython(project);
    const target = join(root, "environments", `${basename(folder).replace(/[^\w.-]/g, "_")}-${createHash("sha256").update(folder).digest("hex").slice(0, 12)}${chosen ? `${ONLY_THIS_RUN}${chosen}` : ""}`);
    const bin = join(target, process.platform === "win32" ? "Scripts" : "bin");
    const python = join(bin, process.platform === "win32" ? "python.exe" : "python");
    const prepared: PreparedEnvironment = { path: [bin], variables: { VIRTUAL_ENV: target }, executable: python };

    // What it was made from: when that changes, it is made again.
    const hash = createHash("sha256").update(`1 ${DEFAULT_PYTHON}${chosen ? ` ${chosen}` : ""}`);
    for (const name of [...requirements, ...definitions]) hash.update(`\n${name}\n`).update(await readFile(join(folder, name)));
    const version = hash.digest("hex");
    const mark = join(target, ".qualnexa-version");
    if (existsSync(python) && await readFile(mark, "utf8").catch(() => "") === version) return prepared;

    const uv = await installUv(context);
    const environment = {
      UV_PYTHON_INSTALL_DIR: join(root, "python"), UV_CACHE_DIR: join(root, "uv-cache"), UV_TOOL_DIR: join(root, "uv-tools"),
      UV_NO_PROGRESS: "1", UV_LINK_MODE: "copy",
      // Trusts what the computer trusts, as the browser does.
      UV_SYSTEM_CERTS: "true", UV_NATIVE_TLS: "true",
      UV_PROJECT_ENVIRONMENT: target, VIRTUAL_ENV: target,
      PATH: [bin, process.env.PATH ?? ""].join(delimiter),
    };
    const run = (...args: string[]) => context.run({ executable: uv, arguments: args, workingDirectory: folder, environment });

    context.log("Preparing the Python of the project and its packages.");
    await rm(target, { recursive: true, force: true });
    await mkdir(dirname(target), { recursive: true });
    const installed = chosen && await pythonProgramFor(chosen);
    await run("venv", ...installed ? ["--python", installed] : pythonFor(project.runtimes.find((item) => item.type === "PYTHON")?.versionConstraint), target);

    const has = (name: string) => definitions.includes(name);
    const pyproject = has("pyproject.toml") ? await readFile(join(folder, "pyproject.toml"), "utf8") : "";
    if (has("uv.lock")) {
      await run("sync", "--frozen", "--all-extras", "--all-groups");
    } else if (has("poetry.lock") || pyproject.includes("[tool.poetry]")) {
      try {
        await run("tool", "run", "poetry", "install", "--no-interaction", "--all-extras");
      } finally {
        // Poetry writes one when there is none, and the project is not changed.
        if (!has("poetry.lock")) await rm(join(folder, "poetry.lock"), { force: true });
      }
    } else {
      if (requirements.length > 0) await run("pip", "install", ...requirements.flatMap((name) => ["-r", name]));
      const packaged = /^\s*\[build-system\]/m.test(pyproject) || has("setup.py");
      if (/^\s*\[project\]/m.test(pyproject)) await run("pip", "install", "-r", "pyproject.toml", "--all-extras", ...groupsOf(pyproject));
      if (packaged && requirements.length === 0) await run("pip", "install", "--editable", ".");
    }

    if (!await canImport(python, module, folder)) await run("pip", "install", PACKAGES[module] ?? module);
    if (await canImport(python, "playwright", folder)) {
      try {
        await context.run({ executable: python, arguments: ["-m", "playwright", "install", ...await browsersOf(folder, CONFIGURATIONS)], workingDirectory: folder, environment });
      } catch {
        context.signal.throwIfAborted();
        context.log("The browsers could not be installed. Running anyway.");
      }
    }
    await writeFile(mark, version);
    return prepared;
  }
}

/** The version that someone chose for this run. */
function chosenPython(project: ProjectManifest): string | undefined {
  const runtime = project.runtimes.find((item) => item.type === "PYTHON");
  return runtime?.chosen ? runtime.versionConstraint : undefined;
}

/** The usual Python when the project accepts it; otherwise what it asks for. */
export function pythonFor(declared = "unspecified"): string[] {
  if (declared === "unspecified") return ["--python", DEFAULT_PYTHON];
  // "~=3.11" accepts 3.12, unlike "~3.11"; "~=3.11.2" does not.
  const range = semver.validRange(declared.replace(/,/g, " ").replace(/~=\s*(?=\d+\.\d+(\.\d)?)/g, (_match, patch) => patch ? "~" : "^").replace(/==/g, "="));
  // Written in another way: uv reads it from the project.
  if (!range) return [];
  return ["--python", semver.satisfies(`${DEFAULT_PYTHON}.0`, range) ? DEFAULT_PYTHON : range.replace(/-0\b/g, "").replace(/ (?!\|)/g, ",")];
}

async function canImport(python: string, module: string, folder: string): Promise<boolean> {
  // `probeCommand` says whether it started, not how it ended. The word is joined
  // because an error shows the line that failed.
  const { rawOutput } = await probeCommand(python, ["-c", `import ${module}; print("qualnexa" + "-yes")`], undefined, { cwd: folder, timeoutMs: 20_000 });
  return rawOutput?.includes("qualnexa-yes") ?? false;
}

/** The groups of development packages that are used to test. */
function groupsOf(pyproject: string): string[] {
  const section = /^\s*\[dependency-groups\]([\s\S]*?)(?=^\s*\[[\w.-]+\]\s*$|(?![\s\S]))/m.exec(pyproject)?.[1] ?? "";
  return ["dev", "test", "tests"].filter((name) => new RegExp(`^\\s*${name}\\s*=`, "m").test(section)).flatMap((name) => ["--group", name]);
}
