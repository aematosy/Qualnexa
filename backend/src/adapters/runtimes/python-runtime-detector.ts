import {
  resolve,
} from "node:path";

import {
  isPythonProject,
} from "../python-project.js";

import type {
  ProjectWorkspace,
  RuntimeDetector,
} from "../../core/inspection/contracts.js";

import type {
  RuntimeRequirement,
} from "../../core/project/model.js";

import {
  firstNonBlank,
  readTextIfExists,
} from "../../core/inspection/file-utils.js";

export class PythonRuntimeDetector
  implements RuntimeDetector {

  async detect(
    workspace: ProjectWorkspace,
  ): Promise<RuntimeRequirement[]> {

    const pythonVersion =
      await readTextIfExists(
        resolve(
          workspace.root,
          ".python-version",
        ),
      );

    const pyproject =
      await readTextIfExists(
        resolve(
          workspace.root,
          "pyproject.toml",
        ),
      );

    const requirementsExists =
      await isPythonProject(
        workspace.root,
      );

    let pyprojectVersion:
      | string
      | undefined;

    if (pyproject) {
      const match =
        pyproject.match(
          /requires-python\s*=\s*["']([^"']+)["']/i,
        ) ??
        // Poetry keeps it among its dependencies.
        pyproject.match(
          /\[tool\.poetry\.dependencies\][^[]*?^python\s*=\s*["']([^"']+)["']/m,
        );

      if (match?.[1]) {
        pyprojectVersion =
          match[1];
      }
    }

    const version =
      firstNonBlank(
        pythonVersion,
        pyprojectVersion,
      );

    if (
      !pyproject &&
      !requirementsExists &&
      !version
    ) {
      return [];
    }

    return [
      {
        type: "PYTHON",
        versionConstraint:
          version ?? "unspecified",
        source:
          pythonVersion
            ? ".python-version"
            : pyprojectVersion
              ? "pyproject.toml"
              : "Python project files",
      },
    ];
  }
}
