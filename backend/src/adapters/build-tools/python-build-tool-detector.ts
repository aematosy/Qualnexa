import {
  resolve,
} from "node:path";

import type {
  BuildToolDetector,
  ProjectWorkspace,
} from "../../core/inspection/contracts.js";

import type {
  BuildToolDescriptor,
} from "../../core/project/model.js";

import {
  isPythonProject,
} from "../python-project.js";

import {
  fileExists,
  readTextIfExists,
} from "../../core/inspection/file-utils.js";

export class PythonBuildToolDetector
  implements BuildToolDetector {

  async detect(
    workspace: ProjectWorkspace,
  ): Promise<BuildToolDescriptor[]> {

    const pyprojectPath =
      resolve(
        workspace.root,
        "pyproject.toml",
      );

    const pyproject =
      await readTextIfExists(
        pyprojectPath,
      );

    if (
      await fileExists(
        resolve(
          workspace.root,
          "uv.lock",
        ),
      )
    ) {
      return [
        {
          type: "UV",
          wrapperAvailable: false,
        },
      ];
    }

    if (
      await fileExists(
        resolve(
          workspace.root,
          "poetry.lock",
        ),
      ) ||
      pyproject?.includes(
        "[tool.poetry]",
      )
    ) {
      return [
        {
          type: "POETRY",
          wrapperAvailable: false,
        },
      ];
    }

    if (
      pyproject ||
      await isPythonProject(
        workspace.root,
      )
    ) {
      return [
        {
          type: "PIP",
          wrapperAvailable: false,
        },
      ];
    }

    return [];
  }
}
