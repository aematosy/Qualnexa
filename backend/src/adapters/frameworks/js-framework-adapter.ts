import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { FrameworkAdapter, ProjectWorkspace } from "../../core/inspection/contracts.js";
import { findFiles } from "../../core/inspection/file-finder.js";
import { projectPath, readJsonIfExists, readTextIfExists } from "../../core/inspection/file-utils.js";
import type { CatalogVocabulary, EnvironmentDescriptor, FrameworkDescriptor, TestCatalog, TestContainerDescriptor, TestSelectorDescriptor } from "../../core/project/model.js";
import { discoverGherkinTests } from "./gherkin-discovery.js";
import { parseJsTests } from "./js-test-parser.js";
import { literalAt, maskSource, matchingBracket, skipSpaces } from "./playwright-test-parser.js";

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

interface JsTool {
  id: string;
  name: string;
  /** Any of these packages says that the project uses it. */
  packages: string[];
  /** Packages that make it run .feature files. */
  gherkin?: string[];
  /** With one of these, the project tests with it and not with this tool. */
  unless?: string[];
  isTest: (path: string) => boolean;
}

const E2E = ["@playwright/test", "playwright", "cypress", "@wdio/cli"];
const SCRIPT = /\.[cm]?[jt]sx?$/;
const named = (path: string) => /(\.|-|_)(cy|spec|specs|test|tests|e2e)\.[cm]?[jt]sx?$/.test(path) || /(^|\/)__tests__\//.test(path) && SCRIPT.test(path);

/** The other test tools of Node.js. What they have in common is that their tests are written with `describe` and `it`. */
const TOOLS: Record<"cypress" | "webdriverio" | "jest" | "vitest" | "mocha" | "cucumber", JsTool> = {
  cypress: {
    id: "cypress", name: "Cypress", packages: ["cypress"],
    gherkin: ["@badeball/cypress-cucumber-preprocessor", "cypress-cucumber-preprocessor"],
    isTest: (path) => /\.cy\.[cm]?[jt]sx?$/.test(path) || /(^|\/)cypress\/(e2e|integration|component)\//.test(path) && SCRIPT.test(path),
  },
  webdriverio: {
    id: "webdriverio", name: "WebdriverIO", packages: ["@wdio/cli"],
    gherkin: ["@wdio/cucumber-framework"],
    isTest: (path) => named(path) || /(^|\/)(specs|e2e|tests?)\//.test(path) && SCRIPT.test(path),
  },
  jest: { id: "jest", name: "Jest", packages: ["jest"], unless: E2E, isTest: named },
  vitest: { id: "vitest", name: "Vitest", packages: ["vitest"], unless: E2E, isTest: named },
  mocha: { id: "mocha", name: "Mocha", packages: ["mocha"], unless: [...E2E, "jest", "vitest"], isTest: (path) => named(path) || /(^|\/)tests?\//.test(path) && SCRIPT.test(path) },
  cucumber: { id: "cucumber", name: "Cucumber.js", packages: ["@cucumber/cucumber"], gherkin: ["@cucumber/cucumber"], unless: ["cypress", "@wdio/cli"], isTest: () => false },
};

const SELECTORS = (vocabulary: CatalogVocabulary): TestSelectorDescriptor[] => [
  { id: "all", displayName: "All", kind: "ALL" },
  { id: "container", displayName: vocabulary.container, kind: "CONTAINER" },
  { id: "test", displayName: vocabulary.test, kind: "TEST" },
  { id: "label", displayName: "Tags", kind: "LABEL" },
];

export class JsFrameworkAdapter implements FrameworkAdapter {
  private readonly tool: JsTool;

  constructor(id: keyof typeof TOOLS) {
    this.tool = TOOLS[id];
  }

  async supports({ root }: ProjectWorkspace): Promise<boolean> {
    const packages = await packagesOf(root);
    return this.tool.packages.some((name) => packages[name]) && !this.tool.unless?.some((name) => packages[name] && !(this.tool.id === "cucumber" && name === "playwright"));
  }

  async inspect({ root }: ProjectWorkspace): Promise<FrameworkDescriptor> {
    const packages = await packagesOf(root);
    const vocabulary = await this.vocabulary(root);
    const appium = this.tool.id === "webdriverio" && Object.keys(packages).some((name) => /appium/.test(name));
    return {
      id: this.tool.id,
      displayName: appium ? "Appium (WebdriverIO)" : this.tool.name,
      version: packages[this.tool.packages[0] ?? ""],
      capabilities: ["DISCOVER_TESTS", "SELECT_ALL", "SELECT_CONTAINER", "SELECT_TEST", "SELECT_LABEL"],
      vocabulary,
      selectors: SELECTORS(vocabulary),
    };
  }

  async discoverTests({ root }: ProjectWorkspace): Promise<TestCatalog> {
    const vocabulary = await this.vocabulary(root);
    const selectors = SELECTORS(vocabulary);
    const packages = await packagesOf(root);
    const features = this.tool.gherkin?.some((name) => packages[name])
      ? await discoverGherkinTests(root, { frameworkId: this.tool.id, vocabulary, selectors })
      : undefined;
    const folders = await this.folders(root);

    const containers: TestContainerDescriptor[] = [...features?.containers ?? []];
    const files = await findFiles(root, (file) => {
      const path = projectPath(root, file);
      return this.tool.isTest(path) || SCRIPT.test(path) && folders.some((folder) => path.startsWith(folder));
    });
    for (const file of files.sort()) {
      const path = projectPath(root, file);
      const tests = parseJsTests(await readFile(file, "utf8"), path);
      if (tests.length > 0) containers.push({ id: path, frameworkId: this.tool.id, name: path, path, vocabulary, labels: [], tests });
    }
    return {
      containers,
      labels: [...new Set([...features?.labels ?? [], ...containers.flatMap((container) => container.tests.flatMap((test) => test.labels))])].sort(),
      selectors,
      testCount: containers.reduce((count, container) => count + container.tests.length, 0),
    };
  }

  /** WebdriverIO: its configuration files (Android, iOS...). Cypress has none of its own: the ones that the project defined for its `--env`. */
  async discoverEnvironments({ root }: ProjectWorkspace): Promise<EnvironmentDescriptor[]> {
    if (this.tool.id === "webdriverio") return (await wdioConfigurations(root)).map(({ id }) => ({ id, displayName: id, isDefault: id === "default" }));
    if (this.tool.id !== "cypress") return [];
    return (await cypressEnvironments(root)).names.map((id) => ({ id, displayName: id, isDefault: id === "default" }));
  }

  private async vocabulary(root: string): Promise<CatalogVocabulary> {
    const packages = await packagesOf(root);
    return this.tool.gherkin?.some((name) => packages[name])
      ? { container: "Feature", test: "Scenario", label: "Tag" }
      : { container: "Spec", test: "Test", label: "Tag" };
  }

  /** Where the project says its Cypress tests are, when it is not the usual folder. */
  private async folders(root: string): Promise<string[]> {
    if (this.tool.id !== "cypress") return [];
    const text = (await cypressConfiguration(root))?.text ?? "";
    return [...text.matchAll(/(?:specPattern|integrationFolder)["']?\s*:\s*\[?\s*["'`]([^"'`]+)["'`]/g)]
      .map((match) => (match[1] ?? "").replace(/^\.\//, "").replace(/[*{[].*$/, ""))
      .filter((folder) => folder.length > 1)
      .map((folder) => folder.endsWith("/") ? folder : `${folder}/`);
  }
}

export async function packagesOf(root: string): Promise<Record<string, string>> {
  const manifest = await readJsonIfExists<PackageJson>(join(root, "package.json"));
  return { ...manifest?.dependencies, ...manifest?.devDependencies };
}

export async function cypressConfiguration(root: string): Promise<{ name: string; text: string } | undefined> {
  for (const name of ["ts", "js", "mjs", "cjs", "mts", "cts"].map((extension) => `cypress.config.${extension}`).concat("cypress.json")) {
    const text = await readTextIfExists(join(root, name));
    if (text !== null) return { name, text };
  }
  return undefined;
}

/** `wdio.conf.ts` is the default one and `wdio.android.conf.ts` is "android". The shared one is not run. */
export async function wdioConfigurations(root: string): Promise<{ id: string; path: string }[]> {
  const files = await findFiles(root, (_path, name) => /^wdio(\.[\w-]+)*\.conf\.[cm]?[jt]s$/.test(name));
  const found = files.sort().map((file) => ({ id: /^wdio\.(.+)\.conf\./.exec(basename(file))?.[1] ?? "default", path: projectPath(root, file) }));
  return found.filter(({ id }) => !/^(shared|base|common)$/.test(id)).filter(({ id }, index, all) => all.findIndex((item) => item.id === id) === index);
}

const VARIABLE = /^(env|envname|env_name|environment|environmentname|configfile|stage|target)$/i;

/** The variable with which the project chooses its environment, and the names that it knows. */
export async function cypressEnvironments(root: string): Promise<{ variable?: string; names: string[] }> {
  const manifest = await readJsonIfExists<PackageJson>(join(root, "package.json"));
  const text = (await cypressConfiguration(root))?.text ?? "";
  const names = new Set<string>();
  let variable = [...text.matchAll(/\.env\??\.(\w+)/g)].map((match) => match[1] ?? "").find((name) => VARIABLE.test(name));

  for (const script of Object.values(manifest?.scripts ?? {})) {
    for (const [, name = "", value = ""] of script.matchAll(/(?:--env\s+|-e\s+|,)["']?([\w-]+)=([\w.-]+)/g)) {
      if (!VARIABLE.test(name) || variable && name !== variable) continue;
      variable ??= name;
      names.add(value);
    }
  }
  if (!variable) return { names: [] };

  // `const environments = { qa: {...}, ... }` in its configuration.
  const code = maskSource(text);
  const start = /\benvironments?\b[^=;{]*=\s*\{/i.exec(code);
  if (start) {
    const open = start.index + start[0].length - 1;
    const close = matchingBracket(code, open);
    for (let position = open + 1; position < close;) {
      position = skipSpaces(code, position);
      const quoted = literalAt(text, code, position);
      const name = quoted?.value ?? /^[\w$]+/.exec(code.slice(position))?.[0];
      const colon = name === undefined ? -1 : skipSpaces(code, quoted ? quoted.end + 1 : position + name.length);
      if (name === undefined || code[colon] !== ":") break;
      names.add(name);
      let next = colon + 1;
      while (next < close && code[next] !== ",") next = "([{".includes(code[next] ?? " ") ? matchingBracket(code, next) + 1 || close : next + 1;
      position = next + 1;
    }
  }
  return { variable, names: [...names] };
}
