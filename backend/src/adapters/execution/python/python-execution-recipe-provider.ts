import {
  join,
} from "node:path";

import type {
  ExecutionRecipeProvider,
} from "../../../core/execution/contracts.js";

import type {
  BuildInvocation,
  ExecutionPlan,
  InvocationContext,
} from "../../../core/execution/model.js";

import type {
  ProjectManifest,
} from "../../../core/project/model.js";

export const PYTEST_FRAMEWORK_ID = "pytest";

function stripAt(label: string): string {
  return label.startsWith("@") ? label.slice(1) : label;
}

/**
 * Runs Pytest projects: `python -m pytest <targets> [-m expr]` with a JUnit
 * report in the execution's reports directory. Tests are selected by file,
 * node id (`path::Class::test`) or marker expression.
 */
export class PythonExecutionRecipeProvider
implements ExecutionRecipeProvider {

  supports(
    project: ProjectManifest,
  ): boolean {
    return project.frameworks.some(
      (framework) => framework.id === PYTEST_FRAMEWORK_ID,
    );
  }

  // Files, node ids and markers cover every selection type.
  canApplySelection(): boolean {
    return true;
  }

  async createInvocation(
    _project: ProjectManifest,
    plan: ExecutionPlan,
    context?: InvocationContext,
  ): Promise<BuildInvocation> {

    const args = ["-m", "pytest"];
    const selection = plan.selection;
    const paths = [...new Set(plan.selectedTests.map((test) => test.path))];

    if (selection.type === "CONTAINER") {
      args.push(...paths.slice(0, 1));
    } else if (selection.type === "TESTS") {
      args.push(...plan.selectedTests.map((test) => test.id));
    } else if (selection.type === "LABELS") {
      if (selection.containerId) {
        args.push(...paths);
      }

      const markers = (selection.labels ?? []).map(stripAt);

      if (markers.length > 0) {
        args.push("-m", markers.join(selection.labelMatch === "ALL" ? " and " : " or "));
      }
    }

    const environment: Record<string, string> = {};

    if (plan.environment) {
      environment.QUALNEXA_ENVIRONMENT = plan.environment;
    }

    if (context) {
      args.push(`--junitxml=${join(context.reportsDirectory, "pytest-junit.xml")}`);
    }

    return {
      tasks: [],
      properties: {},
      arguments: args,
      environment,
    };
  }
}
