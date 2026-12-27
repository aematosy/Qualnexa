
import type {
  ExecutionRecipeProvider,
} from "../../../core/execution/contracts.js";

import {
  join,
} from "node:path";

import type {
  BuildInvocation,
  ExecutionPlan,
  InvocationContext,
} from "../../../core/execution/model.js";

import type {
  ProjectManifest,
} from "../../../core/project/model.js";

import {
  jsToolInvocation,
} from "./js-tool-invocations.js";

const PLAYWRIGHT_FRAMEWORK_ID =
  "playwright";

export class NodeExecutionRecipeProvider
implements ExecutionRecipeProvider {

  // Selection by spec, test and tag is translated in createInvocation.
  canApplySelection(): boolean {
    return true;
  }

  supports(
    project: ProjectManifest,
  ): boolean {

    return project.buildTools.some(
      (buildTool) =>
        [
          "NPM",
          "PNPM",
          "YARN",
        ].includes(
          buildTool.type.toUpperCase(),
        ),
    );
  }

  async createInvocation(
    project: ProjectManifest,
    plan: ExecutionPlan,
    context?: InvocationContext,
  ): Promise<BuildInvocation> {

    // A project may test with several tools: the chosen tests say which one runs.
    const chosen = new Set(plan.selectedTests.map((test) => project.testCatalog.containers.find((item) => item.id === test.containerId)?.frameworkId).filter((id) => id !== undefined));
    if (chosen.size > 1) {
      throw new Error("The chosen tests belong to several tools of the project. Choose the ones of a single tool.");
    }
    const [frameworkId = project.frameworks[0]?.id] = chosen;
    const tool = jsToolInvocation(frameworkId);
    if (tool) return tool(project, plan, context);

    if (frameworkId !== PLAYWRIGHT_FRAMEWORK_ID) {
      throw new Error(
        "No supported Node.js execution framework was detected for this project.",
      );
    }

    return buildPlaywrightInvocation(
      project,
      plan,
      context,
    );
  }
}

function buildPlaywrightInvocation(
  project: ProjectManifest,
  plan: ExecutionPlan,
  context?: InvocationContext,
): BuildInvocation {

  const commandArguments = [
    "playwright",
    "test",
  ];

  const selectedTests =
    plan.selectedTests.filter(
      (test) =>
        test.path.trim().length > 0,
    );

  if (plan.selection.type === "CONTAINER") {
    const path =
      selectedTests[0]?.path;

    if (path) {
      commandArguments.push(path);
    }
  } else if (
    plan.selection.type === "TESTS"
  ) {
    commandArguments.push(
      ...testLocationArguments(
        selectedTests,
      ),
    );
  } else if (
    plan.selection.type === "LABELS"
  ) {
    const labels =
      plan.selection.labels ?? [];

    const grepPattern =
      buildLabelPattern(
        labels,
        plan.selection.labelMatch ?? "ANY",
      );

    if (grepPattern) {
      commandArguments.push(
        "--grep",
        grepPattern,
      );
    }

    if (plan.selection.containerId) {
      const distinctPaths = [
        ...new Set(
          selectedTests.map(
            (test) => test.path,
          ),
        ),
      ];

      commandArguments.push(
        ...distinctPaths,
      );
    }
  }

  const environment: Record<string, string> = {};

  if (plan.environment) {
    // Playwright "environments" are the projects of playwright.config;
    // any other value is only exposed through QUALNEXA_ENVIRONMENT.
    const isPlaywrightProject =
      project.environments.some(
        (candidate) =>
          candidate.id === plan.environment,
      );

    if (isPlaywrightProject) {
      commandArguments.push(
        "--project",
        plan.environment,
      );
    }

    environment.QUALNEXA_ENVIRONMENT =
      plan.environment;
  }

  if (context) {
    // Console output and the HTML report are kept; JUnit goes to the
    // execution's own reports directory so results can be parsed.
    commandArguments.push(
      "--reporter=list,junit,html",
    );

    environment.PLAYWRIGHT_JUNIT_OUTPUT_FILE =
      join(
        context.reportsDirectory,
        "playwright-junit.xml",
      );

    // The HTML reporter would otherwise serve the report and never exit.
    environment.PLAYWRIGHT_HTML_OPEN =
      "never";
  }

  return {
    tasks: [],
    properties: {},
    arguments: commandArguments,
    environment,
  };
}

/**
 * Tests with a line run by location (`path:line`), which is exact even when
 * titles repeat. If any test comes from a catalog inspected before lines
 * were recorded, all of them run by file plus `--grep` on the title.
 */
function testLocationArguments(
  selectedTests: ExecutionPlan["selectedTests"],
): string[] {

  if (
    selectedTests.every(
      (test) => test.line !== undefined,
    )
  ) {
    return [
      ...new Set(
        selectedTests.map(
          (test) => `${test.path}:${test.line}`,
        ),
      ),
    ];
  }

  const args = [
    ...new Set(
      selectedTests.map(
        (test) => test.path,
      ),
    ),
  ];

  const grepPattern =
    buildRegexAlternation(
      selectedTests.map(
        (test) => test.name,
      ),
    );

  if (grepPattern) {
    args.push(
      "--grep",
      grepPattern,
    );
  }

  return args;
}

function buildLabelPattern(
  labels: string[],
  mode: "ANY" | "ALL",
): string | undefined {

  if (labels.length === 0) {
    return undefined;
  }

  const escapedLabels =
    labels.map(
      (label) =>
        escapeRegex(
          normalizeLabel(label),
        ),
    );

  if (mode === "ALL") {
    return escapedLabels
      .map(
        (label) =>
          `(?=.*(?:^|[^A-Za-z0-9_])@${label}(?:$|[^A-Za-z0-9_]))`,
      )
      .join("");
  }

  return escapedLabels.length === 1
    ? `(?:^|[^A-Za-z0-9_])@${escapedLabels[0]}(?:$|[^A-Za-z0-9_])`
    : `(?:^|[^A-Za-z0-9_])@(?:${escapedLabels.join("|")})(?:$|[^A-Za-z0-9_])`;
}

function buildRegexAlternation(
  values: string[],
): string | undefined {

  const unique = [
    ...new Set(
      values
        .map(
          (value) => value.trim(),
        )
        .filter(Boolean),
    ),
  ];

  if (unique.length === 0) {
    return undefined;
  }

  if (unique.length === 1) {
    return escapeRegex(
      unique[0] ?? "",
    );
  }

  return unique
    .map(
      (value) =>
        escapeRegex(value),
    )
    .join("|");
}

function normalizeLabel(
  value: string,
): string {

  return value.startsWith("@")
    ? value.slice(1)
    : value;
}

function escapeRegex(
  value: string,
): string {

  return value.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
}
