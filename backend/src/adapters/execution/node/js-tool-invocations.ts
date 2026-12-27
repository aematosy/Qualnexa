import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import type { BuildInvocation, ExecutionPlan, InvocationContext } from "../../../core/execution/model.js";
import type { ProjectManifest } from "../../../core/project/model.js";
import { cypressConfiguration, cypressEnvironments, wdioConfigurations } from "../../frameworks/js-framework-adapter.js";
import { TITLE_SEPARATOR } from "../../frameworks/js-test-parser.js";
import { nodeScript } from "./node-scripts.js";

type Invocation = (project: ProjectManifest, plan: ExecutionPlan, context?: InvocationContext) => Promise<BuildInvocation>;

const paths = (plan: ExecutionPlan) => [...new Set(plan.selectedTests.map((test) => test.path))];
/** The whole file was chosen, or everything: its tests do not have to be named, also the ones made in a loop. */
const wholeFiles = (plan: ExecutionPlan) => plan.selection.type === "ALL" || plan.selection.type === "CONTAINER";

function invocation(args: string[], plan: ExecutionPlan, environment: Record<string, string> = {}): BuildInvocation {
  return { tasks: [], properties: {}, arguments: args, environment: { ...(plan.environment ? { QUALNEXA_ENVIRONMENT: plan.environment } : {}), ...environment } };
}

/** Full titles, as Jest and Mocha compare them, with a space between; the newer versions of Vitest put " > ". */
function titlePattern(plan: ExecutionPlan, separator = " "): string {
  const titles = plan.selectedTests.map((test) => test.name.split(TITLE_SEPARATOR).map((title) => title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(separator));
  return `^(${[...new Set(titles)].join("|")})$`;
}

/** `path:3:9`, as the tools that run .feature files take it. */
function withLines(plan: ExecutionPlan): string[] {
  if (wholeFiles(plan)) return paths(plan);
  return paths(plan).map((path) => {
    const lines = plan.selectedTests.filter((test) => test.path === path).map((test) => test.line ?? 0).sort((one, other) => one - other);
    return lines.includes(0) ? path : `${path}:${[...new Set(lines)].join(":")}`;
  });
}

const CYPRESS_SUPPORT = ["js", "jsx", "ts", "tsx", "mjs", "cjs"];

/** The support file that Cypress would load by itself. */
function cypressSupport(root: string, text: string, component: boolean): string | undefined {
  const declared = /supportFile["']?\s*:\s*(false|["'`]([^"'`]+)["'`])/.exec(text);
  if (declared?.[1] === "false") return undefined;
  if (declared?.[2] && !declared[2].includes("*")) return resolve(root, declared[2]);
  const names = component ? ["cypress/support/component"] : ["cypress/support/e2e", "cypress/support/index"];
  return names.flatMap((name) => CYPRESS_SUPPORT.map((extension) => join(root, `${name}.${extension}`))).find((file) => existsSync(file));
}

const cypress: Invocation = async (project, plan, context) => {
  const root = project.source.location;
  const configuration = (await cypressConfiguration(root))?.text ?? "";
  const component = /\bcomponent["']?\s*:\s*\{/.test(configuration) && !/\be2e["']?\s*:/.test(configuration);
  const { variable } = await cypressEnvironments(root);
  const reports = context?.reportsDirectory ?? join(root, "cypress", "results");

  const tests: Record<string, string[]> = {};
  for (const test of plan.selectedTests) (tests[test.path] ??= []).push(test.name);

  const request = {
    options: {
      project: root,
      testingType: component ? "component" : "e2e",
      ...(plan.selection.type === "ALL" ? {} : { spec: paths(plan).join(",") }),
      ...(plan.environment && variable ? { env: { [variable]: plan.environment } } : {}),
      // The evidence of this run, apart from the one of earlier runs.
      config: { screenshotsFolder: join(reports, "cypress", "screenshots"), videosFolder: join(reports, "cypress", "videos") },
    },
    ...(wholeFiles(plan) ? {} : { tests, support: cypressSupport(root, configuration, component), separator: TITLE_SEPARATOR }),
    results: join(reports, "cypress-junit.xml"),
  };
  return invocation(["node", nodeScript("cypress-run")], plan, { QUALNEXA_CYPRESS: JSON.stringify(request) });
};

const patternOf = (plan: ExecutionPlan): Record<string, string> => wholeFiles(plan) ? {} : { QUALNEXA_PATTERN: titlePattern(plan) };

const jest: Invocation = async (_project, plan, context) => invocation([
  "jest", "--ci",
  ...(context ? ["--reporters=default", `--reporters=${nodeScript("jest-reporter")}`] : []),
  ...(wholeFiles(plan) ? [] : [`--testNamePattern=${titlePattern(plan)}`]),
  ...(plan.selection.type === "ALL" ? [] : ["--runTestsByPath", ...paths(plan)]),
], plan, context && { QUALNEXA_RESULTS: join(context.reportsDirectory, "jest-junit.xml"), ...patternOf(plan) });

const vitest: Invocation = async (project, plan, context) => {
  // Before version 3 it has no such reports, and its own JUnit is used.
  const version = Number(/\d+/.exec(project.frameworks.find((item) => item.id === "vitest")?.version ?? "")?.[0] ?? 3);
  const results = context && join(context.reportsDirectory, "vitest-junit.xml");
  return invocation([
    "vitest", "run",
    ...(plan.selection.type === "ALL" ? [] : paths(plan)),
    ...(wholeFiles(plan) ? [] : [`--testNamePattern=${titlePattern(plan, "(?: > | )")}`]),
    ...(results ? ["--reporter=default", ...(version >= 3 ? [`--reporter=${nodeScript("vitest-reporter")}`] : ["--reporter=junit", `--outputFile.junit=${results}`])] : []),
  ], plan, results ? { QUALNEXA_RESULTS: results, ...patternOf(plan) } : {});
};

const MOCHA_CONFIGURATIONS = [".mocharc.js", ".mocharc.cjs", ".mocharc.json", ".mocharc.jsonc", ".mocharc.yml", ".mocharc.yaml"];

const mocha: Invocation = async (project, plan, context) => {
  const configured = MOCHA_CONFIGURATIONS.some((name) => existsSync(join(project.source.location, name)));
  return invocation([
    "mocha",
    ...(context ? ["--reporter", nodeScript("mocha-reporter")] : []),
    // The files of its configuration are added to these, so the tests are always named.
    ...(plan.selection.type === "ALL" ? [] : ["--grep", titlePattern(plan)]),
    ...(plan.selection.type === "ALL" && configured ? [] : paths(plan)),
  ], plan, context && { QUALNEXA_RESULTS: join(context.reportsDirectory, "mocha-junit.xml") });
};

const webdriverio: Invocation = async (project, plan, context) => {
  const configurations = await wdioConfigurations(project.source.location);
  const configuration = plan.environment
    ? configurations.find((item) => item.id === plan.environment) ?? configurations[0]
    : configurations.find((item) => item.id === "default") ?? configurations[0];
  if (!configuration) throw new Error("The project has no wdio.conf file, so WebdriverIO cannot run its tests.");

  const features = plan.selectedTests.some((test) => test.path.endsWith(".feature"));
  return invocation([
    "wdio", "run", configuration.path,
    ...(plan.selection.type === "ALL" ? [] : (features ? withLines(plan) : paths(plan)).flatMap((path) => ["--spec", path])),
    ...(wholeFiles(plan) || features ? [] : ["--mochaOpts.grep", titlePattern(plan)]),
    ...(context ? ["--reporters", nodeScript("webdriverio-reporter")] : []),
  ], plan, context && { QUALNEXA_RESULTS: context.reportsDirectory });
};

const cucumber: Invocation = async (_project, plan, context) => invocation([
  "cucumber-js",
  ...(plan.selection.type === "ALL" ? [] : withLines(plan)),
  ...(context ? ["--format", "progress", "--format", `junit:${join(context.reportsDirectory, "cucumber-junit.xml")}`] : []),
], plan);

const TOOLS: Record<string, Invocation> = { cypress, jest, vitest, mocha, webdriverio, cucumber };

export function jsToolInvocation(frameworkId: string | undefined): Invocation | undefined {
  return frameworkId === undefined ? undefined : TOOLS[frameworkId];
}
