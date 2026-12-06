import type {
  ProjectManifest,
} from "../../../core/project/model.js";

import type {
  ExecutionRecipeProvider,
} from "../../../core/execution/contracts.js";

import type {
  BuildInvocation,
  ExecutionPlan,
  InvocationContext,
} from "../../../core/execution/model.js";

import type {
  FrameworkSelectionStrategy,
} from "../contracts/framework-selection-strategy.js";

import {
  buildTagExpression,
} from "../shared/tag-expression.js";

import {
  resolveFrameworkEnvironmentProperty,
  resolveFrameworkReportProperties,
  resolveFrameworkTagStrategy,
} from "../shared/framework-tag-strategy.js";

const DEFAULT_ENVIRONMENT_PROPERTY =
  "karate.env";

export class MavenExecutionRecipeProvider
implements ExecutionRecipeProvider {

  constructor(
    private readonly selectionStrategies:
      FrameworkSelectionStrategy[] = [],
  ) {}

  supports(
    project: ProjectManifest,
  ): boolean {

    return project.buildTools.some(
      (buildTool) =>
        buildTool.type.toUpperCase() ===
        "MAVEN",
    );
  }

  canApplySelection(
    project: ProjectManifest,
    plan: ExecutionPlan,
  ): boolean {

    const selectionType =
      plan.selection.type;

    if (selectionType === "ALL") {
      return true;
    }

    const frameworkIds =
      project.frameworks.map(
        (framework) => framework.id,
      );

    const hasStrategy =
      this.selectionStrategies.some(
        (strategy) =>
          frameworkIds.includes(
            strategy.frameworkId,
          ),
      );

    if (selectionType === "LABELS") {
      const mavenProfiles =
        project.executionProfiles.filter(
          (profile) =>
            profile.buildToolId.toUpperCase() ===
            "MAVEN",
        );

      return (
        hasStrategy ||
        resolveTargetNames(mavenProfiles, "labels").length > 0 ||
        resolveFrameworkTagStrategy(frameworkIds) !== undefined
      );
    }

    return hasStrategy;
  }

  async createInvocation(
    project: ProjectManifest,
    plan: ExecutionPlan,
    context?: InvocationContext,
  ): Promise<BuildInvocation> {

    const mavenProfiles =
      project.executionProfiles.filter(
        (profile) =>
          profile.buildToolId.toUpperCase() ===
          "MAVEN",
      );

    const tasks =
      mavenProfiles
        .flatMap(
          (profile) => profile.tasks,
        )
        .filter(
          (task, index, all) =>
            all.indexOf(task) === index,
        );

    const properties:
      Record<string, string> = {};

    let testClassFilter:
      string[] | undefined;

    const frameworkIds =
      project.frameworks.map(
        (framework) => framework.id,
      );

    const environmentPropertyNames =
      resolveTargetNames(
        mavenProfiles,
        "environment",
      );

    const labelsPropertyNames =
      resolveTargetNames(
        mavenProfiles,
        "labels",
      );

    if (context) {
      Object.assign(
        properties,
        resolveFrameworkReportProperties(
          frameworkIds,
          context.reportsDirectory,
        ),
      );
    }

    if (plan.environment) {
      const targets =
        environmentPropertyNames.length > 0
          ? environmentPropertyNames
          : [
              resolveFrameworkEnvironmentProperty(
                frameworkIds,
              ) ??
                DEFAULT_ENVIRONMENT_PROPERTY,
            ];

      for (const target of targets) {
        properties[target] =
          plan.environment;
      }
    }

    // ALL goes through the strategy too: it may pick which runner to use
    // (Karate) so that a project with several runners does not run twice.
    {
      const matchingStrategy =
        this.selectionStrategies.find(
          (strategy) =>
            frameworkIds.includes(
              strategy.frameworkId,
            ),
        );

      const override =
        await matchingStrategy?.resolve(
          project.source.location,
          plan,
          plan.selectedTests,
        );

      // Tags first, then the framework strategy on top: a strategy may
      // restrict features (Cucumber) or replace the same property (Karate).
      if (
        plan.selection.type === "LABELS"
      ) {
        const expression =
          buildTagExpression(
            plan.selection.labels ?? [],
            plan.selection.labelMatch ??
              "ANY",
          );

        if (expression) {
          const strategy =
            resolveFrameworkTagStrategy(
              frameworkIds,
            );

          const targets =
            labelsPropertyNames.length > 0
              ? labelsPropertyNames
              : strategy
                ? [strategy.propertyName]
                : [];

          for (const target of targets) {
            properties[target] =
              labelsPropertyNames.length > 0 &&
              labelsPropertyNames.includes(target)
                ? expression
                : strategy
                  ? strategy.formatValue(
                      expression,
                    )
                  : expression;
          }
        }
      }

      if (override) {
        Object.assign(
          properties,
          override.properties,
        );

        testClassFilter =
          override.testClassFilter;
      }
    }

    return {
      tasks:
        tasks.length > 0
          ? tasks
          : ["test"],

      properties,

      arguments: [],

      testClassFilter,
    };
  }
}

function resolveTargetNames(
  profiles: ProjectManifest["executionProfiles"],
  parameterId: string,
): string[] {

  return [
    ...new Set(
      profiles
        .flatMap(
          (profile) =>
            profile.parameterBindings,
        )
        .filter(
          (binding) =>
            binding.parameterId ===
            parameterId,
        )
        .map(
          (binding) =>
            binding.targetName ??
            parameterId,
        ),
    ),
  ];
}
