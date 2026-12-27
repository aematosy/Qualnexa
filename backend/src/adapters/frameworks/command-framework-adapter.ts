import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

import type { FrameworkAdapter, ProjectWorkspace } from "../../core/inspection/contracts.js";
import { findFiles } from "../../core/inspection/file-finder.js";
import { projectPath, readJsonIfExists } from "../../core/inspection/file-utils.js";
import type { CatalogVocabulary, FrameworkDescriptor, TestCatalog, TestSelectorDescriptor } from "../../core/project/model.js";

/** The id of the projects whose tests are run with the commands of the project. */
export const COMMANDS = "commands";

/** Where the execution wants its reports, inside a command. */
export const REPORTS = "{reports}";

const VOCABULARY: CatalogVocabulary = { container: "File", test: "Command", label: "Tag" };
const SELECTORS: TestSelectorDescriptor[] = [
  { id: "all", displayName: "All", kind: "ALL" },
  { id: "container", displayName: "File", kind: "CONTAINER" },
  { id: "test", displayName: "Command", kind: "TEST" },
];

interface Commands {
  name: string;
  path: string;
  /** The first one is what runs when everything is chosen. */
  commands: { command: string; name?: string; path?: string }[];
}

const TESTS = /test|e2e|spec|cypress|wdio|appium|detox|newman|k6|testcafe|nightwatch|codecept/i;
const NOT_TESTS = /^(pre|post)|open|watch|:ui|report|lint|type|debug|headed|install|codegen|clean|coverage/i;

/**
 * Any other project, with what it says itself: the scripts of package.json,
 * the suites of Robot Framework and Behave, or the usual command of Go, .NET,
 * Ruby, PHP, Maven and Gradle. Nothing is guessed from the code.
 */
async function commandsOf(root: string): Promise<Commands | undefined> {
  const manifest = await readJsonIfExists<{ scripts?: Record<string, string> }>(join(root, "package.json"));
  const scripts = Object.entries(manifest?.scripts ?? {}).filter(([name, script]) => /^[\w:.-]+$/.test(name) && TESTS.test(name) && !NOT_TESTS.test(name) && !/no test specified/.test(script)).map(([name]) => name);
  if (scripts.length > 0) {
    return { name: "npm scripts", path: "package.json", commands: scripts.sort((one, other) => Number(other === "test") - Number(one === "test")).map((name) => ({ command: `npm run ${name}`, ...(name === "test" ? { name: "All the tests (npm run test)" } : {}) })) };
  }

  const files: string[] = await readdir(root).catch(() => []);
  const suites = (await findFiles(root, (_path, name) => name.endsWith(".robot"))).map((file) => projectPath(root, file));
  const withTests: string[] = [];
  for (const path of suites.sort()) if (/^\*+\s*(Test Cases?|Tasks?)/im.test(await readFile(join(root, path), "utf8"))) withTests.push(path);
  if (withTests.length > 0) {
    const robot = (what: string) => `python -m robot --outputdir ${REPORTS}/robot --xunit ${REPORTS}/robot-junit.xml ${what}`;
    return { name: "Robot Framework", path: ".", commands: [{ command: robot("."), name: "All the suites" }, ...withTests.filter((path) => !/\s/.test(path)).map((path) => ({ command: robot(path), name: path, path }))] };
  }

  if (existsSync(join(root, "features", "steps")) && !files.includes("Gemfile")) {
    const features = (await findFiles(join(root, "features"), (_path, name) => name.endsWith(".feature"))).map((file) => projectPath(root, file)).sort();
    const behave = (what: string) => `python -m behave --junit --junit-directory ${REPORTS}${what}`;
    if (features.length > 0) return { name: "Behave", path: "features", commands: [{ command: behave(""), name: "All the features" }, ...features.filter((path) => !/\s/.test(path)).map((path) => ({ command: behave(` ${path}`), name: path, path }))] };
  }

  const one = (name: string, path: string, command: string): Commands => ({ name, path, commands: [{ command }] });
  if (files.includes("go.mod")) return one("Go", "go.mod", "go test -v ./...");
  const net = files.find((name) => /\.slnx?$/.test(name)) ?? files.find((name) => /\.(cs|fs|vb)proj$/.test(name));
  if (net) return one(".NET", net, "dotnet test");
  if (files.includes("Gemfile")) return existsSync(join(root, "features")) ? one("Cucumber (Ruby)", "Gemfile", "bundle exec cucumber") : existsSync(join(root, "spec")) ? one("RSpec", "Gemfile", "bundle exec rspec") : undefined;
  const phpunit = files.find((name) => /^phpunit(\.dist)?\.xml(\.dist)?$/.test(name));
  if (phpunit) return one("PHPUnit", phpunit, `php vendor/bin/phpunit --log-junit ${REPORTS}/phpunit-junit.xml`);
  if (files.includes("pom.xml")) return one("Maven", "pom.xml", "mvn -B test");
  const gradle = files.find((name) => /^build\.gradle(\.kts)?$/.test(name));
  if (gradle) return one("Gradle", gradle, "gradle test");
  return undefined;
}

/** For a project that no other adapter knows. */
export class CommandFrameworkAdapter implements FrameworkAdapter {
  constructor(private readonly known: FrameworkAdapter[]) {}

  async supports(workspace: ProjectWorkspace): Promise<boolean> {
    for (const adapter of this.known) if (await adapter.supports(workspace)) return false;
    return await commandsOf(workspace.root) !== undefined;
  }

  async inspect({ root }: ProjectWorkspace): Promise<FrameworkDescriptor> {
    return { id: COMMANDS, displayName: (await commandsOf(root))?.name ?? "Commands", capabilities: ["DISCOVER_TESTS", "SELECT_ALL", "SELECT_TEST"], vocabulary: VOCABULARY, selectors: SELECTORS };
  }

  async discoverTests({ root }: ProjectWorkspace): Promise<TestCatalog> {
    const found = await commandsOf(root);
    const tests = (found?.commands ?? []).map(({ command, name, path }) => ({ id: command, name: name ?? command, path: path ?? found?.path ?? "", labels: [] }));
    return {
      containers: found ? [{ id: COMMANDS, frameworkId: COMMANDS, name: found.name, path: found.path, vocabulary: VOCABULARY, labels: [], tests }] : [],
      labels: [], selectors: SELECTORS, testCount: tests.length,
    };
  }
}
