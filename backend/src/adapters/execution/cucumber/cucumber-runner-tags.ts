import {
  readFile,
} from "node:fs/promises";

import {
  findFiles,
} from "../../../core/inspection/file-finder.js";

/** Cucumber's standard property for the tag expression; it wins over the runner's. */
export const CUCUMBER_TAGS_PROPERTY = "cucumber.filter.tags";

/**
 * A tag expression every scenario meets. An empty value is not enough:
 * Cucumber ignores it and goes back to the runner's own expression.
 */
export const EVERY_SCENARIO = "not @qualnexa-none";

const RUNNER_TAGS_PATTERN =
  /\btags\s*=\s*\{?\s*"([^"]*)"\s*(\+)?/g;

const PLACEHOLDER_PATTERN =
  /^\$\{([\w.-]+)\}$/;

/**
 * Some runners declare `tags = "${tags}"` and expect the tags on the command
 * line. Without them Cucumber looks for a tag literally named "${tags}" and
 * runs nothing. True when that is the only tag filter of the project's
 * runners: a real one (`not @ignore`, or a value for the placeholder in the
 * pom) is a decision of the project and must stay in force.
 */
export async function runnersWaitForTags(
  workspaceRoot: string,
): Promise<boolean> {

  const files =
    await findFiles(
      workspaceRoot,
      (_path, name) =>
        name === "pom.xml" ||
        /\.(java|kt|groovy)$/.test(name),
    );

  const placeholders =
    new Set<string>();

  const poms: string[] = [];

  for (const file of files) {
    const content =
      await readFile(file, "utf8");

    if (file.endsWith("pom.xml")) {
      poms.push(content);
      continue;
    }

    if (!content.includes("CucumberOptions")) {
      continue;
    }

    const code =
      content
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");

    for (const [, value = "", concatenated] of code.matchAll(RUNNER_TAGS_PATTERN)) {
      const placeholder =
        concatenated
          ? undefined
          : value.replace(/^\\/, "").match(PLACEHOLDER_PATTERN)?.[1];

      if (placeholder) {
        placeholders.add(placeholder);
      } else if (value.trim() || concatenated) {
        return false;
      }
    }
  }

  return (
    placeholders.size > 0 &&
    ![...placeholders].some((name) =>
      poms.some((pom) => hasValue(pom, name)),
    )
  );
}

function hasValue(
  pom: string,
  property: string,
): boolean {

  const name =
    property.replace(/[.]/g, "\\.");

  return [
    ...pom.matchAll(
      new RegExp(`<${name}>([^<]*)</${name}>`, "g"),
    ),
  ].some(([, value = ""]) =>
    value.trim() !== "" &&
    value.trim() !== `\${${property}}`,
  );
}
