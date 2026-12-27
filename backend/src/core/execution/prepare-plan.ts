import type { ProjectManifest } from "../project/model.js";
import { withToolVersions } from "../project/tool-versions.js";
import type { ExecutionPlan, ExecutionRequest } from "./model.js";
import { resolveJavaRuntime } from "../../environment/jdk-selection.js";
import { getExecutionPreferences } from "./execution-preferences-store.js";
import { ExecutionPlanner } from "./execution-planner.js";
import type { ExecutionService } from "./execution-service.js";

const planner = new ExecutionPlanner();

/** The plan to run a project on this machine, with what may prevent it. */
export async function prepareExecutionPlan(
  executionService: ExecutionService,
  project: ProjectManifest,
  request: ExecutionRequest,
): Promise<ExecutionPlan> {
  const preferences = await getExecutionPreferences(project.id);
  const plan = planner.createPlan(project, request, { hasCustomCommand: Boolean(preferences?.customCommand) });
  const javaRuntime = await resolveJavaRuntime(withToolVersions(project, request.toolVersions), request.toolVersions?.JAVA ? undefined : preferences?.jdkPath);
  const selectionCheck = executionService.assessSelection(project, plan, preferences);

  if (selectionCheck) {
    plan.readiness.push(selectionCheck);
    if (selectionCheck.status === "BLOCKED") plan.status = "BLOCKED";
  }

  if (javaRuntime) {
    plan.readiness.push(javaRuntime.readiness);
    plan.runtimeSelection = { javaHome: javaRuntime.javaHome, missingJava: javaRuntime.missingJava };
  }

  return plan;
}
