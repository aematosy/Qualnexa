import {
  homedir,
} from "node:os";

import {
  isAbsolute,
  resolve,
} from "node:path";

const MAX_INTERPOLATION_PASSES = 10;

function withoutBlocks(
  xml: string,
  tags: string[],
): string {
  return tags.reduce(
    (text, tag) =>
      text.replace(
        new RegExp(`<${tag}(\\s[^>]*)?>[\\s\\S]*?</${tag}>`, "g"),
        "",
      ),
    xml,
  );
}

function firstTagValue(
  xml: string,
  tag: string,
): string | undefined {
  return xml
    .match(new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`))?.[1];
}

/**
 * Resolves the build output directory a pom.xml declares in
 * `<build><directory>`, interpolating `${...}` with the POM's own
 * properties, project coordinates, `user.home`, `basedir` and `env.*`.
 *
 * Returns undefined when the POM keeps Maven's default (`<root>/target`)
 * or when a placeholder cannot be resolved (parent POMs, profiles and
 * settings.xml are not read), so callers fall back to the project only.
 */
export function resolveMavenBuildDirectory(
  pom: string,
  projectRoot: string,
): string | undefined {

  const xml =
    pom.replace(/<!--[\s\S]*?-->/g, "");

  // Only the project's own <build>: profiles and nested blocks may
  // declare other <directory> elements (resources, plugins...).
  const projectLevel =
    withoutBlocks(xml, ["parent", "profiles", "dependencies", "dependencyManagement", "reporting"]);

  const build =
    projectLevel.match(/<build>([\s\S]*?)<\/build>/)?.[1];

  if (!build) {
    return undefined;
  }

  const declared =
    firstTagValue(
      withoutBlocks(build, ["resources", "testResources", "plugins", "pluginManagement", "extensions", "filters"]),
      "directory",
    );

  if (!declared) {
    return undefined;
  }

  const properties =
    new Map<string, string>();

  const propertiesBlock =
    projectLevel.match(/<properties>([\s\S]*?)<\/properties>/)?.[1] ?? "";

  for (const match of propertiesBlock.matchAll(/<([\w.-]+)>\s*([^<]*?)\s*<\/\1>/g)) {
    properties.set(match[1] as string, match[2] as string);
  }

  const coordinates =
    withoutBlocks(projectLevel, ["build", "properties"]);

  for (const key of ["artifactId", "groupId", "version"]) {
    const value = firstTagValue(coordinates, key);
    if (value) {
      properties.set(`project.${key}`, value);
    }
  }

  properties.set("user.home", homedir());
  properties.set("basedir", projectRoot);
  properties.set("project.basedir", projectRoot);

  let directory = declared;

  for (let pass = 0; pass < MAX_INTERPOLATION_PASSES && directory.includes("${"); pass += 1) {
    directory = directory.replace(
      /\$\{([^}]+)\}/g,
      (placeholder, name: string) =>
        name.startsWith("env.")
          ? process.env[name.slice(4)] ?? placeholder
          : properties.get(name) ?? placeholder,
    );
  }

  if (directory.includes("${")) {
    return undefined;
  }

  const absolute =
    isAbsolute(directory)
      ? resolve(directory)
      : resolve(projectRoot, directory);

  return absolute === resolve(projectRoot, "target")
    ? undefined
    : absolute;
}
