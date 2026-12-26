import type {
  FrameworkSelectionOverride,
  FrameworkSelectionStrategy,
} from "../contracts/framework-selection-strategy.js";

import type {
  ExecutionPlan,
  SelectedTest,
} from "../../../core/execution/model.js";

import {
  CUCUMBER_TAGS_PROPERTY,
  EVERY_SCENARIO,
  runnersWaitForTags,
} from "./cucumber-runner-tags.js";

/** Cucumber's standard property for the features (and lines) to run. */
export const CUCUMBER_FEATURES_PROPERTY = "cucumber.features";

/**
 * Restricts Cucumber-based runs (Serenity BDD, plain Cucumber) to the
 * selected features or scenarios through `cucumber.features`, which takes
 * precedence over the runner's @CucumberOptions(features). Paths are
 * relative to the project root, the working directory of the build.
 *
 * Tags are not handled here: the recipe provider applies them through the
 * project's tag property, and these properties are added on top. The
 * exception is a selection without tags in a project whose runner waits for
 * them (`tags = "${tags}"`): it would run nothing.
 */
export class CucumberSelectionStrategy
implements FrameworkSelectionStrategy {

  constructor(
    readonly frameworkId: string,
  ) {}

  async resolve(
    workspaceRoot: string,
    plan: ExecutionPlan,
    selectedTests: SelectedTest[],
  ): Promise<FrameworkSelectionOverride | undefined> {

    const features =
      this.restrictFeatures(
        plan,
        selectedTests,
      );

    if (
      plan.selection.type === "LABELS" ||
      !(await runnersWaitForTags(workspaceRoot))
    ) {
      return features;
    }

    return {
      properties: {
        ...features?.properties,
        [CUCUMBER_TAGS_PROPERTY]:
          EVERY_SCENARIO,
      },
    };
  }

  private restrictFeatures(
    plan: ExecutionPlan,
    selectedTests: SelectedTest[],
  ): FrameworkSelectionOverride | undefined {

    const selection =
      plan.selection;

    if (selection.type === "CONTAINER") {
      return featuresOverride(
        uniquePaths(selectedTests),
      );
    }

    if (selection.type === "TESTS") {
      const linesByPath =
        new Map<string, number[]>();

      for (const test of selectedTests) {
        const lines =
          linesByPath.get(test.path) ?? [];

        if (
          test.line !== undefined &&
          !lines.includes(test.line)
        ) {
          lines.push(test.line);
        }

        linesByPath.set(test.path, lines);
      }

      return featuresOverride(
        [...linesByPath.entries()].map(
          ([path, lines]) =>
            lines.length > 0
              ? `${path}:${lines.sort((a, b) => a - b).join(":")}`
              : path,
        ),
      );
    }

    if (
      selection.type === "LABELS" &&
      selection.containerId
    ) {
      return featuresOverride(
        uniquePaths(selectedTests),
      );
    }

    return undefined;
  }
}

function uniquePaths(
  selectedTests: SelectedTest[],
): string[] {
  return [
    ...new Set(
      selectedTests.map(
        (test) => test.path,
      ),
    ),
  ];
}

function featuresOverride(
  features: string[],
): FrameworkSelectionOverride | undefined {

  return features.length > 0
    ? {
        properties: {
          [CUCUMBER_FEATURES_PROPERTY]:
            features.join(","),
        },
      }
    : undefined;
}
