import {
  projectPath,
} from "../../core/inspection/file-utils.js";

import {
  readFile,
} from "node:fs/promises";

import type {
  CatalogVocabulary,
  TestCatalog,
  TestCaseDescriptor,
  TestContainerDescriptor,
  TestSelectorDescriptor,
} from "../../core/project/model.js";

import {
  findFiles,
} from "../../core/inspection/file-finder.js";

export interface GherkinDiscoveryOptions {
  frameworkId: string;

  vocabulary: CatalogVocabulary;

  selectors: TestSelectorDescriptor[];
}

export async function discoverGherkinTests(
  root: string,
  options: GherkinDiscoveryOptions,
): Promise<TestCatalog> {

  const featureFiles =
    await findFiles(
      root,
      (_path, name) =>
        name.endsWith(".feature"),
    );

  const containers:
    TestContainerDescriptor[] = [];

  const allLabels =
    new Set<string>();

  let testCount = 0;

  for (const file of featureFiles) {
    const content =
      await readFile(
        file,
        "utf8",
      );

    const lines =
      content.split(/\r?\n/);

    let containerName =
      projectPath(
        root,
        file,
      );

    let pendingLabels:
      string[] = [];

    let containerLabels:
      string[] = [];

    const tests:
      TestCaseDescriptor[] = [];

    for (
      let index = 0;
      index < lines.length;
      index++
    ) {
      const line =
        lines[index]?.trim() ?? "";

      if (line.startsWith("@")) {
        pendingLabels =
          line
            .split(/\s+/)
            .filter(
              (value) =>
                value.startsWith("@"),
            );

        continue;
      }

      if (
        /^Feature:/i.test(line)
      ) {
        containerName =
          line.replace(
            /^Feature:\s*/i,
            "",
          );

        containerLabels =
          [...pendingLabels];

        containerLabels.forEach(
          (label) =>
            allLabels.add(label),
        );

        pendingLabels = [];

        continue;
      }

      if (
        /^(Scenario|Scenario Outline|Scenario Template):/i.test(
          line,
        )
      ) {
        const name =
          line.substring(
            line.indexOf(":") + 1,
          ).trim();

        pendingLabels.forEach(
          (label) =>
            allLabels.add(label),
        );

        tests.push({
          id:
            `${projectPath(root, file)}:${index + 1}`,

          name,

          path:
            projectPath(
              root,
              file,
            ),

          line:
            index + 1,

          labels:
            [...pendingLabels],
        });

        pendingLabels = [];

        testCount++;

        continue;
      }

      if (
        line.length > 0 &&
        !line.startsWith("#")
      ) {
        pendingLabels = [];
      }
    }

    containers.push({
      id:
        projectPath(
          root,
          file,
        ),

      frameworkId:
        options.frameworkId,

      name:
        containerName,

      path:
        projectPath(
          root,
          file,
        ),

      vocabulary:
        options.vocabulary,

      labels:
        containerLabels,

      tests,
    });
  }

  return {
    containers,

    labels:
      [...allLabels].sort(),

    selectors:
      options.selectors,

    testCount,
  };
}