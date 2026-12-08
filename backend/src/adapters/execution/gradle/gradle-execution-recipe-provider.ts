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

export class GradleExecutionRecipeProvider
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
        "GRADLE",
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
      return (
        hasStrategy ||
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

    const properties:
      Record<string, string> = {};

    let testClassFilter:
      string[] | undefined;

    const frameworkIds =
      project.frameworks.map(
        (framework) => framework.id,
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
      properties[
        resolveFrameworkEnvironmentProperty(
          frameworkIds,
        ) ??
          DEFAULT_ENVIRONMENT_PROPERTY
      ] = plan.environment;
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

          properties[
            strategy?.propertyName ??
              "cucumber.filter.tags"
          ] =
            strategy
              ? strategy.formatValue(
                  expression,
                )
              : expression;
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
      tasks: ["test"],
      properties,
      arguments: [],
      testClassFilter,
    };
  }
}
