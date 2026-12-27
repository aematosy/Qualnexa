import { delimiter, join } from "node:path";

import type { EnvironmentPreparer, PreparationContext, PreparedEnvironment } from "../../core/execution/contracts.js";
import type { ExecutionPlan } from "../../core/execution/model.js";
import type { ProjectManifest } from "../../core/project/model.js";
import { findExecutable, isExecutable } from "../../environment/find-executable.js";
import { javaTrustOptions } from "../../environment/java-trust.js";
import { parseJavaMajorVersion } from "../../environment/java-version.js";
import { installGradle, installJava, installMaven } from "../../environment/toolchain/tools.js";

const isWindows = process.platform === "win32";

/** The Java that the project declares, and its Maven or Gradle. */
export class JavaEnvironmentPreparer implements EnvironmentPreparer {
  async prepare(project: ProjectManifest, plan: ExecutionPlan, context: PreparationContext): Promise<PreparedEnvironment | undefined> {
    const tool = project.buildTools.find((item) => ["MAVEN", "GRADLE"].includes(item.type.toUpperCase()));
    const path: string[] = [];
    const variables: Record<string, string> = {};
    let major = parseJavaMajorVersion(project.runtimes.find((item) => item.type === "JAVA")?.versionConstraint);

    const missing = plan.runtimeSelection?.missingJava;
    if (missing !== undefined) {
      try {
        const java = await installJava(missing, context);
        major = java.major;
        variables.JAVA_HOME = java.home;
        path.push(join(java.home, "bin"));
      } catch (error) {
        context.signal.throwIfAborted();
        // A newer one is installed: better than not running.
        if (!plan.runtimeSelection?.javaHome) throw error;
        context.log(`Java ${missing} could not be downloaded: ${error instanceof Error ? error.message : "unknown reason"} Using ${plan.runtimeSelection.javaHome}.`);
      }
    }

    let executable: string | undefined;
    if (tool) {
      const maven = tool.type.toUpperCase() === "MAVEN";
      const name = maven ? "mvn" : "gradle";
      // A copied project may lose the permission to run its wrapper.
      const wrapper = tool.wrapperAvailable && isExecutable(join(project.source.location, isWindows ? (maven ? "mvnw.cmd" : "gradlew.bat") : maven ? "mvnw" : "gradlew"));
      if (!wrapper) {
        if (!findExecutable(name)) path.push(maven ? await installMaven(context) : await installGradle(major, context));
        executable = findExecutable(name, [...path, process.env.PATH ?? ""].join(delimiter));
      }
    }

    if (tool) {
      try {
        const trust = await javaTrustOptions(variables.JAVA_HOME ?? plan.runtimeSelection?.javaHome);
        if (trust) variables.JAVA_TOOL_OPTIONS = trust;
      } catch (error) {
        context.log(`Java will only trust its own certificates: ${error instanceof Error ? error.message : "unknown reason"}`);
      }
    }

    return { path, variables, executable };
  }
}
