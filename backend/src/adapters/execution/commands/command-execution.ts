import { join } from "node:path";

import type { BuildCommandAdapter, ExecutionRecipeProvider } from "../../../core/execution/contracts.js";
import type { BuildInvocation, ExecutionPlan, InvocationContext, ProcessSpecification } from "../../../core/execution/model.js";
import type { ProjectManifest } from "../../../core/project/model.js";
import { COMMANDS, REPORTS } from "../../frameworks/command-framework-adapter.js";
import { resolvePythonInterpreter } from "../python/python-build-command-adapter.js";

const supports = (project: ProjectManifest) => project.frameworks.some((item) => item.id === COMMANDS);

/** The command that the project has for its tests, one at a time. */
export class CommandExecutionRecipeProvider implements ExecutionRecipeProvider {
  supports = supports;

  /** Several commands cannot be one run, and running another thing instead would be worse. */
  canApplySelection(_project: ProjectManifest, plan: ExecutionPlan): boolean {
    return plan.selection.type === "CONTAINER" || plan.selection.type === "TESTS" && plan.selectedTests.length === 1;
  }

  createInvocation(project: ProjectManifest, plan: ExecutionPlan, context?: InvocationContext): Promise<BuildInvocation> {
    const commands = project.testCatalog.containers.flatMap((container) => container.tests);
    if (plan.selection.type !== "TESTS" && commands.length > 1 && !commands[0]?.name.startsWith("All ")) {
      throw new Error("The project has several commands and none of them runs all its tests. Choose the one to run.");
    }
    const command = plan.selection.type === "TESTS" ? plan.selectedTests[0]?.id : commands[0]?.id;
    // Only a command read from the project, never one that comes with the request.
    if (!command || !commands.some((item) => item.id === command)) throw new Error("The project no longer has that command.");
    const reports = context?.reportsDirectory ?? join(project.source.location, "reports");
    return Promise.resolve({
      tasks: [], properties: {},
      arguments: command.split(" ").map((part) => part.replace(REPORTS, reports)),
      environment: plan.environment ? { QUALNEXA_ENVIRONMENT: plan.environment } : {},
    });
  }
}

export class CommandBuildCommandAdapter implements BuildCommandAdapter {
  supports = supports;

  createProcessSpecification(project: ProjectManifest, invocation: BuildInvocation): ProcessSpecification {
    const root = project.source.location;
    const [program = "", ...args] = invocation.arguments;
    return { executable: this.program(project, root, program), arguments: args, workingDirectory: root, environment: { ...invocation.environment } };
  }

  private program(project: ProjectManifest, root: string, program: string): string {
    const windows = process.platform === "win32";
    if (program === "python") return resolvePythonInterpreter(root);
    if (program === "npm") return project.buildTools.find((item) => ["PNPM", "YARN"].includes(item.type.toUpperCase()))?.type.toLowerCase() ?? "npm";
    const wrapper = project.buildTools.some((item) => item.wrapperAvailable && ["MAVEN", "GRADLE"].includes(item.type.toUpperCase()));
    if (program === "mvn") return wrapper ? join(root, windows ? "mvnw.cmd" : "mvnw") : windows ? "mvn.cmd" : "mvn";
    if (program === "gradle") return wrapper ? join(root, windows ? "gradlew.bat" : "gradlew") : windows ? "gradle.bat" : "gradle";
    return program;
  }
}
