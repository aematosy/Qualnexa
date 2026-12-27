import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { FrameworkAdapter, ProjectWorkspace } from "../../core/inspection/contracts.js";
import { findFiles } from "../../core/inspection/file-finder.js";
import { projectPath } from "../../core/inspection/file-utils.js";
import type { CatalogVocabulary, EnvironmentDescriptor, FrameworkDescriptor, TestCatalog, TestContainerDescriptor, TestSelectorDescriptor } from "../../core/project/model.js";
import { discoverGherkinTests } from "./gherkin-discovery.js";
import { parseJavaTests } from "./java-test-parser.js";

const CLASSES: CatalogVocabulary = { container: "Class", test: "Test", label: "Tag" };
const FEATURES: CatalogVocabulary = { container: "Feature", test: "Scenario", label: "Tag" };

const selectorsOf = (vocabulary: CatalogVocabulary): TestSelectorDescriptor[] => [
  { id: "all", displayName: "All", kind: "ALL" },
  { id: "container", displayName: vocabulary.container, kind: "CONTAINER" },
  { id: "test", displayName: vocabulary.test, kind: "TEST" },
  { id: "label", displayName: "Tags", kind: "LABEL" },
];

const BUILD = ["pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"];

/** What Maven and Gradle say about the project and its modules. */
export async function buildFiles(root: string): Promise<string> {
  if (!BUILD.some((name) => existsSync(join(root, name)))) return "";
  const files = await findFiles(root, (_path, name) => /^(pom\.xml|build\.gradle(\.kts)?|libs\.versions\.toml)$/.test(name));
  return (await Promise.all(files.map((file) => readFile(file, "utf8").catch(() => "")))).join("\n");
}

const hasFeatures = async (root: string) => (await findFiles(root, (_path, name) => name.endsWith(".feature"))).length > 0;

const isTestNg = (build: string) => /\btestng\b/i.test(build) && !/junit-jupiter|org\.junit\.jupiter/.test(build);

/** What the project tests with, for its name to say more than the runner of its tests. */
const LIBRARIES: [RegExp, string][] = [
  [/io\.appium|java-client/, "Appium"],
  [/com\.codeborne|selenide/, "Selenide"],
  [/selenium/, "Selenium"],
  [/rest-assured|restassured/, "REST Assured"],
  [/com\.microsoft\.playwright/, "Playwright for Java"],
];

function describe(id: string, runner: string, build: string, vocabulary: CatalogVocabulary, version?: string): FrameworkDescriptor {
  const libraries = LIBRARIES.filter(([pattern, name]) => pattern.test(build) && !(name === "Selenium" && /io\.appium|com\.codeborne|selenide/.test(build))).map(([, name]) => name);
  return {
    id,
    displayName: libraries.length > 0 ? `${libraries.join(" + ")} (${runner})` : runner,
    version,
    capabilities: ["DISCOVER_TESTS", "SELECT_ALL", "SELECT_CONTAINER", "SELECT_TEST", "SELECT_LABEL"],
    vocabulary,
    selectors: selectorsOf(vocabulary),
  };
}

/** `config-qa.properties` or `application-dev.yml`: the environments that the project has files for. */
async function environmentsOf(root: string): Promise<EnvironmentDescriptor[]> {
  const files = await findFiles(root, (_path, name) => /^(config|application|env|environment)[-._][\w-]+\.(properties|ya?ml|json|conf)$/i.test(name));
  const names = files.map((file) => basename(file).replace(/^[a-z]+[-._]/i, "").replace(/\.[a-z]+$/i, ""));
  return [...new Set(names)].sort().map((id) => ({ id, displayName: id }));
}

/** Tests written in Java or Kotlin with JUnit or TestNG: Selenium, REST Assured, Appium and any other library. */
export class JavaFrameworkAdapter implements FrameworkAdapter {
  async supports({ root }: ProjectWorkspace): Promise<boolean> {
    const build = await buildFiles(root);
    if (build === "" || /karate/i.test(build)) return false;
    // With .feature files its tests are those: Serenity or Cucumber.
    if (/serenity|cucumber/i.test(build) && await hasFeatures(root)) return false;
    return (await this.discoverTests({ root })).testCount > 0;
  }

  async inspect({ root }: ProjectWorkspace): Promise<FrameworkDescriptor> {
    const build = await buildFiles(root);
    const testng = isTestNg(build);
    const five = /junit-jupiter|org\.junit\.jupiter|useJUnitPlatform|junit-bom/.test(build);
    const runner = testng ? "TestNG" : five ? "JUnit 5" : "JUnit";
    return describe(testng ? "testng" : "junit", runner, build, CLASSES);
  }

  discoverEnvironments({ root }: ProjectWorkspace): Promise<EnvironmentDescriptor[]> {
    return environmentsOf(root);
  }

  async discoverTests({ root }: ProjectWorkspace): Promise<TestCatalog> {
    // Maven and Gradle look for no tests in the main code.
    const files = await findFiles(root, (file, name) => /\.(java|kt)$/.test(name) && !/(^|\/)src\/main\//.test(projectPath(root, file)));
    const containers: TestContainerDescriptor[] = [];
    const frameworkId = isTestNg(await buildFiles(root)) ? "testng" : "junit";
    for (const file of files.sort()) {
      const path = projectPath(root, file);
      const tests = parseJavaTests(await readFile(file, "utf8"), path);
      if (tests.length > 0) containers.push({ id: path, frameworkId, name: basename(path).replace(/\.\w+$/, ""), path, vocabulary: CLASSES, labels: [], tests });
    }
    return {
      containers,
      labels: [...new Set(containers.flatMap((container) => container.tests.flatMap((test) => test.labels)))].sort(),
      selectors: selectorsOf(CLASSES),
      testCount: containers.reduce((count, container) => count + container.tests.length, 0),
    };
  }
}

/** Cucumber with Maven or Gradle, without Serenity. */
export class CucumberFrameworkAdapter implements FrameworkAdapter {
  async supports({ root }: ProjectWorkspace): Promise<boolean> {
    const build = await buildFiles(root);
    return /cucumber|info\.cukes/i.test(build) && !/serenity|karate/i.test(build) && hasFeatures(root);
  }

  async inspect({ root }: ProjectWorkspace): Promise<FrameworkDescriptor> {
    const build = await buildFiles(root);
    return describe("cucumber", "Cucumber", build, FEATURES, /cucumber\.version>\s*([\d.]+)/i.exec(build)?.[1]);
  }

  discoverEnvironments({ root }: ProjectWorkspace): Promise<EnvironmentDescriptor[]> {
    return environmentsOf(root);
  }

  discoverTests({ root }: ProjectWorkspace): Promise<TestCatalog> {
    return discoverGherkinTests(root, { frameworkId: "cucumber", vocabulary: FEATURES, selectors: selectorsOf(FEATURES) });
  }
}

