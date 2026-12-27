import {
  mkdirSync,
  writeFileSync,
} from "node:fs";

import {
  join,
} from "node:path";

import {
  dataDirectory,
} from "../../../config/data-dir.js";

import type {
  ProjectManifest,
} from "../../../core/project/model.js";

import type {
  BuildCommandAdapter,
} from "../../../core/execution/contracts.js";

import type {
  BuildInvocation,
  ProcessSpecification,
} from "../../../core/execution/model.js";

/**
 * Gradle runs the tests in another process, which does not see the -D of the
 * command unless the build says so: without this, choosing one scenario would
 * run them all. It also skips tests that passed before with the same files.
 */
const INIT_SCRIPT = `def chosen = gradle.startParameter.systemPropertiesArgs
allprojects {
    afterEvaluate { project ->
        project.tasks.withType(Test).configureEach { task ->
            chosen.each { name, value -> task.systemProperty(name, value) }
            // In a project with modules, only some have the chosen tests.
            task.filter.failOnNoMatchingTests = false
            task.outputs.upToDateWhen { false }
            task.outputs.cacheIf { false }
        }
    }
}
`;

function initScript(): string {
  const directory = join(dataDirectory(), "gradle");
  const file = join(directory, "qualnexa.init.gradle");
  mkdirSync(directory, { recursive: true });
  writeFileSync(file, INIT_SCRIPT);
  return file;
}

export class GradleBuildCommandAdapter
implements BuildCommandAdapter {

  supports(
    project: ProjectManifest,
  ): boolean {

    return project.buildTools.some(
      (buildTool) =>
        buildTool.type.toUpperCase() ===
        "GRADLE",
    );
  }

  createProcessSpecification(
    project: ProjectManifest,
    invocation: BuildInvocation,
  ): ProcessSpecification {

    const root =
      project.source.location;

    const gradleBuild =
      project.buildTools.find(
        (buildTool) =>
          buildTool.type.toUpperCase() ===
          "GRADLE",
      );

    const isWindows =
      process.platform === "win32";

    const executable =
      gradleBuild?.wrapperAvailable
        ? join(
            root,
            isWindows
              ? "gradlew.bat"
              : "gradlew",
          )
        : isWindows
          ? "gradle.bat"
          : "gradle";

    const propertyArguments =
      Object.entries(
        invocation.properties,
      ).map(
        ([key, value]) =>
          `-D${key}=${value}`,
      );

    const testClassArguments =
      (
        invocation.testClassFilter ?? []
      ).flatMap(
        (className) => {
          // `Class#one+other`, as Maven writes it, is one filter for each method.
          const [name = "", methods] = className.split("#");
          return (methods?.split("+") ?? [""]).flatMap(
            (method) => ["--tests", `*${name}${method && `.${method}`}`],
          );
        },
      );

    return {
      executable,

      arguments: [
        "--init-script",
        initScript(),
        ...invocation.tasks,
        ...propertyArguments,
        ...testClassArguments,
        ...invocation.arguments,
      ],

      workingDirectory:
        root,

      environment: {
        ...(invocation.environment ?? {}),
      },
    };
  }
}
