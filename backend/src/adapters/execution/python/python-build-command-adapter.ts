import {
  existsSync,
} from "node:fs";

import {
  join,
} from "node:path";

import type {
  BuildCommandAdapter,
} from "../../../core/execution/contracts.js";

import type {
  BuildInvocation,
  ProcessSpecification,
} from "../../../core/execution/model.js";

import type {
  ProjectManifest,
} from "../../../core/project/model.js";

import {
  PYTEST_FRAMEWORK_ID,
} from "./python-execution-recipe-provider.js";

const isWindows =
  process.platform === "win32";

/**
 * The project's own virtual environment (.venv, then venv) when present,
 * otherwise the system interpreter. The
 * environments that Qualnexa prepares come from PythonEnvironmentPreparer.
 */
export function resolvePythonInterpreter(
  projectRoot: string,
  exists: (path: string) => boolean = existsSync,
): string {

  for (const directory of [".venv", "venv"]) {
    const interpreter =
      isWindows
        ? join(projectRoot, directory, "Scripts", "python.exe")
        : join(projectRoot, directory, "bin", "python");

    if (exists(interpreter)) {
      return interpreter;
    }
  }

  return isWindows ? "python" : "python3";
}

export class PythonBuildCommandAdapter
implements BuildCommandAdapter {

  supports(
    project: ProjectManifest,
  ): boolean {
    return project.frameworks.some(
      (framework) => framework.id === PYTEST_FRAMEWORK_ID,
    );
  }

  createProcessSpecification(
    project: ProjectManifest,
    invocation: BuildInvocation,
  ): ProcessSpecification {
    return {
      executable:
        resolvePythonInterpreter(project.source.location),
      arguments: [
        ...invocation.arguments,
      ],
      workingDirectory:
        project.source.location,
      environment: {
        ...(invocation.environment ?? {}),
      },
    };
  }
}
