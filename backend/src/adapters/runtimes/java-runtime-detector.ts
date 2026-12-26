import {
  resolve,
} from "node:path";

import type {
  RuntimeDetector,
  ProjectWorkspace,
} from "../../core/inspection/contracts.js";

import type {
  RuntimeRequirement,
} from "../../core/project/model.js";

import {
  firstNonBlank,
  readTextIfExists,
} from "../../core/inspection/file-utils.js";

export class JavaRuntimeDetector
  implements RuntimeDetector {

  async detect(
    workspace: ProjectWorkspace,
  ): Promise<RuntimeRequirement[]> {

    const pomPath =
      resolve(workspace.root, "pom.xml");

    const gradlePath =
      resolve(
        workspace.root,
        "build.gradle",
      );

    const gradleKtsPath =
      resolve(
        workspace.root,
        "build.gradle.kts",
      );

    const javaVersionPath =
      resolve(
        workspace.root,
        ".java-version",
      );

    const toolVersionsPath =
      resolve(
        workspace.root,
        ".tool-versions",
      );

    const pom =
      await readTextIfExists(pomPath);

    const gradle =
      firstNonBlank(
        await readTextIfExists(
          gradlePath,
        ),
        await readTextIfExists(
          gradleKtsPath,
        ),
      );

    const javaVersion =
      await readTextIfExists(
        javaVersionPath,
      );

    const toolVersions =
      await readTextIfExists(
        toolVersionsPath,
      );

    let detected:
      | string
      | undefined;

    let source:
      | string
      | undefined;

    if (javaVersion?.trim()) {
      detected = javaVersion.trim();
      source = ".java-version";
    }

    if (!detected && toolVersions) {
      const match =
        toolVersions.match(
          /^java\s+([^\s]+)$/m,
        );

      if (match?.[1]) {
        detected = match[1];
        source = ".tool-versions";
      }
    }

    if (!detected && pom) {
      const properties = [
        "maven.compiler.release",
        "maven.compiler.source",
        "java.version",
      ];

      for (const property of properties) {
        const escaped =
          property.replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&",
          );

        const match =
          pom.match(
            new RegExp(
              `<${escaped}>\\s*([^<]+?)\\s*</${escaped}>`,
              "i",
            ),
          );

        if (match?.[1]) {
          detected =
            resolveProperty(pom, match[1].trim());

          source =
            `pom.xml:${property}`;

          break;
        }
      }
    }

    // The configuration of the compiler plugin.
    if (!detected && pom) {
      const match =
        pom.match(/<artifactId>\s*maven-compiler-plugin\s*<\/artifactId>[\s\S]*?<(release|source)>\s*([^<]+?)\s*<\/\1>/);

      if (match?.[2]) {
        detected = resolveProperty(pom, match[2]);
        source = "pom.xml:maven-compiler-plugin";
      }
    }

    if (!detected && gradle) {
      const patterns = [
        /JavaLanguageVersion\.of\(\s*(\d+)\s*\)/,
        /sourceCompatibility\s*=\s*['"]?JavaVersion\.VERSION_(\d+)/,
        /sourceCompatibility\s*=\s*['"]?(\d+)/,
      ];

      for (const pattern of patterns) {
        const match =
          gradle.match(pattern);

        if (match?.[1]) {
          detected =
            match[1].replace(
              "_",
              ".",
            );

          source =
            "Gradle build";

          break;
        }
      }
    }

    if (!detected && !pom && !gradle) {
      return [];
    }

    return [
      {
        type: "JAVA",
        versionConstraint:
          detected ?? "unspecified",
        source:
          source ?? (pom ? "pom.xml" : "Gradle build"),
      },
    ];
  }
}

/** The value behind `${name}`, or nothing when the pom does not say it. */
function resolveProperty(pom: string, value: string): string | undefined {
  const name = /^\$\{([\w.-]+)\}$/.exec(value)?.[1];
  if (!name) return value;
  const found = new RegExp(`<${name.replace(/\./g, "\\.")}>\\s*([^<$]+?)\\s*</`).exec(pom)?.[1];
  return found;
}
