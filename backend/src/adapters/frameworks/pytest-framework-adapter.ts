import {
  readFile,
} from "node:fs/promises";

import {
  resolve,
} from "node:path";

import type {
  FrameworkAdapter,
  ProjectWorkspace,
} from "../../core/inspection/contracts.js";

import type {
  FrameworkDescriptor,
  TestCatalog,
  TestContainerDescriptor,
} from "../../core/project/model.js";

import {
  parsePytestFile,
} from "./pytest-test-parser.js";

import {
  findFiles,
} from "../../core/inspection/file-finder.js";

import {
  readTextIfExists,
  projectPath,
} from "../../core/inspection/file-utils.js";

const descriptor: FrameworkDescriptor = {
  id:
    "pytest",

  displayName:
    "Pytest",

  capabilities: [
    "DISCOVER_TESTS",
    "SELECT_ALL",
    "SELECT_CONTAINER",
    "SELECT_TEST",
    "SELECT_LABEL",
  ],

  vocabulary: {
    container:
      "Module",

    test:
      "Test",

    label:
      "Marker",
  },

  selectors: [
    {
      id:
        "all",

      displayName:
        "All",

      kind:
        "ALL",
    },

    {
      id:
        "container",

      displayName:
        "Module",

      kind:
        "CONTAINER",
    },

    {
      id:
        "test",

      displayName:
        "Test",

      kind:
        "TEST",
    },

    {
      id:
        "label",

      displayName:
        "Markers",

      kind:
        "LABEL",
    },
  ],
};

export class PytestFrameworkAdapter
  implements FrameworkAdapter {

  async supports(
    workspace: ProjectWorkspace,
  ): Promise<boolean> {

    const pyproject =
      await readTextIfExists(
        resolve(
          workspace.root,
          "pyproject.toml",
        ),
      );

    const requirements =
      await readTextIfExists(
        resolve(
          workspace.root,
          "requirements.txt",
        ),
      );

    return Boolean(
      pyproject
        ?.toLowerCase()
        .includes("pytest") ||
      requirements
        ?.toLowerCase()
        .includes("pytest"),
    );
  }

  async inspect(
    _workspace: ProjectWorkspace,
  ): Promise<FrameworkDescriptor> {

    return descriptor;
  }

  async discoverTests(
    workspace: ProjectWorkspace,
  ): Promise<TestCatalog> {

    const files =
      await findFiles(
        workspace.root,
        (_path, name) =>
          /^test_.*\.py$/i.test(name) ||
          /_test\.py$/i.test(name),
      );

    const containers:
      TestContainerDescriptor[] = [];

    const markers =
      new Set<string>();

    let testCount = 0;

    for (const file of files) {
      const content =
        await readFile(
          file,
          "utf8",
        );

      const relativePath =
        projectPath(
          workspace.root,
          file,
        );

      const tests =
        parsePytestFile(
          content,
          relativePath,
        );

      const fileLabels =
        [...new Set(tests.flatMap((test) => test.labels))].sort();

      fileLabels.forEach(
        (label) => markers.add(label),
      );

      testCount +=
        tests.length;

      containers.push({
        id:
          projectPath(
            workspace.root,
            file,
          ),

        frameworkId:
          descriptor.id,

        name:
          projectPath(
            workspace.root,
            file,
          ),

        path:
          projectPath(
            workspace.root,
            file,
          ),

        vocabulary:
          descriptor.vocabulary,

        labels:
          fileLabels,

        tests,
      });
    }

    return {
      containers,

      labels:
        [...markers].sort(),

      selectors:
        descriptor.selectors,

      testCount,
    };
  }
}