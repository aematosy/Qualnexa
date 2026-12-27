import type {
  ProjectManifest,
} from "../core/project/model.js";

import type {
  ReadinessCheck,
} from "../core/execution/model.js";

import {
  discoverJdks,
  type JdkCandidate,
} from "./jdk-discovery.js";

import {
  toolsAreInstalled,
} from "../config/tools-dir.js";

import {
  DEFAULT_JAVA,
} from "./toolchain/tools.js";

import {
  parseJavaMajorVersion,
} from "./java-version.js";

export interface JavaRuntimeSelection {
  /**
   * JDK to run with. Undefined means no override: the process inherits
   * the backend's JAVA_HOME / PATH (the system default).
   */
  javaHome?: string | undefined;

  /** Version to download before running; `javaHome` is what is used if that fails. */
  missingJava?: number | undefined;

  readiness: ReadinessCheck;
}

function describe(
  jdk: JdkCandidate | undefined,
): string {

  if (!jdk) {
    return "the system default Java";
  }

  return `Java ${jdk.version ?? "?"} (${jdk.path})`;
}

function check(
  status: ReadinessCheck["status"],
  message: string,
): ReadinessCheck {

  return {
    id: "java-runtime",
    label: "Java runtime",
    status,
    message,
  };
}

/**
 * Chooses the JDK for a Java project:
 * 1. a JDK the user pinned in the project's execution preferences;
 * 2. otherwise an installed JDK with the major version the project declares
 *    (preferring the system default when it already matches);
 * 3. otherwise, when Qualnexa may install tools, the exact version is downloaded;
 * 4. otherwise the closest newer JDK, with a warning;
 * 5. otherwise the system default, with a warning.
 */
export function selectJavaRuntime(
  requiredVersion: string | undefined,
  preferredJdkPath: string | undefined,
  candidates: JdkCandidate[],
  mayInstall = false,
): JavaRuntimeSelection {

  const requiredMajor =
    parseJavaMajorVersion(
      requiredVersion,
    );

  const systemDefault =
    candidates.find(
      (candidate) =>
        candidate.isSystemDefault,
    );

  if (preferredJdkPath) {
    const pinned =
      candidates.find(
        (candidate) =>
          candidate.path === preferredJdkPath,
      );

    if (!pinned) {
      return {
        javaHome:
          preferredJdkPath,

        readiness:
          check(
            "WARNING",
            `The pinned JDK ${preferredJdkPath} was not found among the installed JDKs. ` +
            "Choose another one in the execution configuration.",
          ),
      };
    }

    const tooOld =
      requiredMajor !== undefined &&
      pinned.majorVersion !== undefined &&
      pinned.majorVersion < requiredMajor;

    return {
      javaHome:
        pinned.path,

      readiness:
        check(
          tooOld
            ? "WARNING"
            : "PASS",
          tooOld
            ? `Pinned ${describe(pinned)} is older than the Java ${requiredMajor} the project requires.`
            : `Pinned ${describe(pinned)}.`,
        ),
    };
  }

  if (requiredMajor === undefined && !systemDefault && mayInstall) {
    return {
      missingJava: DEFAULT_JAVA,
      readiness: check("PASS", `This computer has no Java. Qualnexa downloads Java ${DEFAULT_JAVA} for this run and keeps it.`),
    };
  }

  if (requiredMajor === undefined) {
    return {
      readiness:
        check(
          "PASS",
          `No Java version declared by the project; using ${describe(systemDefault)}.`,
        ),
    };
  }

  const exact =
    (
      systemDefault?.majorVersion === requiredMajor
        ? systemDefault
        : undefined
    ) ??
    candidates.find(
      (candidate) =>
        candidate.majorVersion === requiredMajor,
    );

  if (exact) {
    return {
      javaHome:
        exact.path,

      readiness:
        check(
          "PASS",
          `Project requires Java ${requiredMajor}; using ${describe(exact)}.`,
        ),
    };
  }

  const closestNewer =
    candidates
      .filter(
        (candidate) =>
          candidate.majorVersion !== undefined &&
          candidate.majorVersion > requiredMajor,
      )
      .sort(
        (left, right) =>
          (left.majorVersion ?? 0) -
          (right.majorVersion ?? 0),
      )[0];

  if (mayInstall) {
    return {
      javaHome: closestNewer?.path,
      missingJava: requiredMajor,
      readiness: check("PASS", `The project requires Java ${requiredMajor}. Qualnexa downloads it for this run and keeps it; the Java of this computer does not change.`),
    };
  }

  if (closestNewer) {
    return {
      javaHome:
        closestNewer.path,

      readiness:
        check(
          "WARNING",
          `Java ${requiredMajor} is not installed; using the closest newer ${describe(closestNewer)}. ` +
          `Install JDK ${requiredMajor} for an exact match.`,
        ),
    };
  }

  return {
    readiness:
      check(
        "WARNING",
        `Project requires Java ${requiredMajor}, but no compatible JDK is installed; ` +
        `using ${describe(systemDefault)}. Install JDK ${requiredMajor}.`,
      ),
  };
}

/**
 * Resolves the JDK for a project, or undefined when the project does not
 * run on Java.
 */
export async function resolveJavaRuntime(
  project: ProjectManifest,
  preferredJdkPath: string | undefined,
): Promise<JavaRuntimeSelection | undefined> {

  const javaRuntime =
    project.runtimes.find(
      (runtime) =>
        runtime.type === "JAVA",
    );

  if (!javaRuntime) {
    return undefined;
  }

  const selection = selectJavaRuntime(
    javaRuntime.versionConstraint,
    preferredJdkPath,
    await discoverJdks(),
    toolsAreInstalled(),
  );

  // Someone chose it: running with another one would not be what they asked for.
  return javaRuntime.chosen && selection.missingJava !== undefined
    ? { ...selection, javaHome: undefined, readiness: check("PASS", `Java ${selection.missingJava} is downloaded only for this run.`) }
    : selection;
}
