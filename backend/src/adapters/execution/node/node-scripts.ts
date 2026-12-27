import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { dataDirectory } from "../../../config/data-dir.js";

/** What every script uses to write its results in the format that Qualnexa reads. */
const JUNIT = `
const { mkdirSync, writeFileSync } = require("node:fs");
const { dirname, relative } = require("node:path");
const clean = (value) => String(value ?? "").replace(/\\u001b\\[[0-9;]*m/g, "").replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]/g, "");
const xml = (value) => clean(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\\n/g, "&#10;");
const inProject = (file) => (file && /^([A-Za-z]:)?[\\\\/]/.test(file) ? relative(process.cwd(), file) : file || "").split("\\\\").join("/");
function writeResults(file, tests) {
  const cases = tests.map(({ path, titles, status, seconds, error, flaky }) => {
    const message = clean(error).split("\\n")[0];
    const inside = status === "skipped" ? "<skipped/>" : status === "failed" ? '<failure message="' + xml(message) + '">' + xml(error) + "</failure>" : flaky ? '<flakyFailure message="Passed when it was repeated"/>' : "";
    return '<testcase classname="' + xml(inProject(path)) + '" name="' + xml(titles.join(" \\u203a ")) + '" time="' + (seconds || 0) + '">' + inside + "</testcase>";
  });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '<?xml version="1.0" encoding="UTF-8"?>\\n<testsuites><testsuite name="results" tests="' + tests.length + '">' + cases.join("\\n") + "</testsuite></testsuites>");
}
`;

/**
 * Cypress has no option to run one test: it is given a support file that loads
 * the one of the project and registers only the chosen ones. The project, its
 * configuration and its own reports stay as they are.
 */
const CYPRESS = `${JUNIT}
const { mkdtempSync, realpathSync, rmSync } = require("node:fs");
const { createRequire } = require("node:module");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const request = JSON.parse(process.env.QUALNEXA_CYPRESS);
const cypress = createRequire(join(process.cwd(), "package.json"))("cypress");
const own = request.tests ? mkdtempSync(join(realpathSync(tmpdir()), "qualnexa-cypress-")) : undefined;
const forget = () => own && rmSync(own, { recursive: true, force: true });
process.on("exit", forget);
if (own) {
  const support = join(own, "support.js");
  const wanted = Object.fromEntries(Object.entries(request.tests));
  writeFileSync(support, (request.support ? "import " + JSON.stringify(request.support.split("\\\\").join("/")) + ";\\n" : "") + "(" + String(function (tests, separator) {
    const chosen = tests[Cypress.spec.relative.split("\\\\").join("/")] || [];
    const feature = /\\.feature$/.test(Cypress.spec.relative);
    const groups = [];
    const isChosen = (title) => feature
      ? chosen.some((name) => name === title || title.startsWith(name + " (example #"))
      : chosen.includes(groups.concat(title).join(separator));
    const over = (names, make) => names.forEach((name) => {
      const real = window[name];
      if (!real) return;
      const mine = make(real);
      Object.assign(mine, real);
      ["only", "skip"].forEach((kind) => { if (real[kind]) mine[kind] = make(real[kind]); });
      window[name] = mine;
    });
    over(["describe", "context"], (real) => function (title, ...rest) {
      const body = rest.pop();
      if (typeof body !== "function") return real.call(this, title, ...rest, body);
      return real.call(this, title, ...rest, function () {
        groups.push(title);
        try { return body.call(this); } finally { groups.pop(); }
      });
    });
    over(["it", "specify"], (real) => function (title, ...rest) {
      return isChosen(title) ? real.call(this, title, ...rest) : undefined;
    });
  }) + ")(" + JSON.stringify(wanted) + ", " + JSON.stringify(request.separator) + ");\\n");
  request.options.config.supportFile = support;
}
cypress.run(request.options).then((result) => {
  if (result.status === "failed") {
    console.error(clean(result.message));
    process.exit(1);
  }
  const tests = result.runs.flatMap((run) => (run.tests || []).map((test) => {
    const attempts = test.attempts || [];
    const length = test.duration ?? attempts.reduce((sum, item) => sum + (item.wallClockDuration || item.duration || 0), 0);
    return {
      path: run.spec.relative, titles: test.title, seconds: length / 1000, error: test.displayError,
      status: test.state === "passed" ? "passed" : test.state === "failed" ? "failed" : "skipped",
      flaky: test.state === "passed" && attempts.length > 1,
    };
  }).concat(run.error && !(run.tests || []).length ? [{ path: run.spec.relative, titles: [run.spec.name], status: "failed", error: run.error }] : []));
  writeResults(request.results, tests);
  process.exit(result.totalFailed > 0 || tests.some((test) => test.status === "failed") ? 1 : 0);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
`;

/** The ones that were not chosen are not skipped tests: they are not part of the run. */
const CHOSEN = `
const chosen = (status, titles) => status !== "skipped" || !process.env.QUALNEXA_PATTERN || new RegExp(process.env.QUALNEXA_PATTERN).test(titles.join(" "));
`;

const JEST = `${JUNIT}${CHOSEN}
module.exports = class {
  onRunComplete(_, results) {
    writeResults(process.env.QUALNEXA_RESULTS, results.testResults.flatMap((file) => file.testResults.length > 0
      ? file.testResults.map((test) => ({
        path: file.testFilePath, titles: [...test.ancestorTitles, test.title], seconds: (test.duration || 0) / 1000,
        status: test.status === "passed" || test.status === "failed" ? test.status : "skipped", error: test.failureMessages.join("\\n"), flaky: test.status === "passed" && test.invocations > 1,
      }))
      : file.failureMessage ? [{ path: file.testFilePath, titles: ["The file could not be run"], status: "failed", error: file.failureMessage }] : []).filter((test) => chosen(test.status, test.titles)));
  }
};
`;

const VITEST = `import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
${JUNIT}${CHOSEN}
const titlesOf = (test) => { const titles = []; for (let item = test; item && item.type !== "module"; item = item.parent) titles.unshift(item.name); return titles; };
export default class {
  onTestRunEnd(modules) {
    writeResults(process.env.QUALNEXA_RESULTS, modules.flatMap((file) => {
      const text = (errors) => (errors || []).map((error) => error.stack || error.message).join("\\n");
      const tests = [...file.children.allTests()].map((test) => {
        const { state, errors } = test.result();
        const { duration, flaky } = test.diagnostic() || {};
        return { path: file.moduleId, titles: titlesOf(test), seconds: (duration || 0) / 1000, status: state === "passed" || state === "failed" ? state : "skipped", error: text(errors), flaky };
      });
      const broken = file.errors().length > 0 ? [{ path: file.moduleId, titles: ["The file could not be run"], status: "failed", error: text(file.errors()) }] : [];
      return [...broken, ...tests].filter((test) => chosen(test.status, test.titles));
    }));
  }
}
`;

/** It also shows what the usual reporter of Mocha does. */
const MOCHA = `${JUNIT}
const { createRequire } = require("node:module");
const { join } = require("node:path");
const { reporters } = createRequire(join(process.cwd(), "package.json"))("mocha");
module.exports = class extends reporters.Spec {
  constructor(runner, options) {
    super(runner, options);
    const tests = [];
    const add = (status) => (test, error) => tests.push({ path: test.file || test.parent?.file, titles: test.titlePath(), seconds: (test.duration || 0) / 1000, status, error: error && (error.stack || error.message || error) });
    runner.on("pass", add("passed"));
    runner.on("fail", add("failed"));
    runner.on("pending", add("skipped"));
    runner.once("end", () => writeResults(process.env.QUALNEXA_RESULTS, tests));
  }
};
`;

/** WebdriverIO runs each file in a process, so each one writes its own results. */
const WEBDRIVERIO = `${JUNIT}
const { EventEmitter } = require("node:events");
const { join } = require("node:path");
class QualnexaReporter extends EventEmitter {
  constructor() {
    super();
    this.isSynchronised = true;
    this.tests = [];
    this.features = [];
    this.specs = [];
    this.on("runner:start", (event) => { this.specs = (event.specs || []).map((spec) => spec.replace(/^file:\\/\\//, "")); });
    this.on("suite:start", (event) => this.features.push({ title: event.title, uid: event.uid, type: event.type, failed: undefined, skipped: false, from: Date.now(), file: event.file }));
    this.on("suite:end", () => {
      const suite = this.features.pop();
      if (suite?.type === "scenario") this.add(suite, [suite.title], suite.failed ? "failed" : suite.skipped ? "skipped" : "passed", Date.now() - suite.from, suite.failed);
    });
    const step = () => this.features.at(-1)?.type === "scenario" && this.features.at(-1);
    const text = (event) => event.error && (event.error.stack || event.error.message) || "Failed";
    this.on("test:pass", (event) => { if (!step()) this.add(event, this.titles(event), "passed", event.duration); });
    this.on("test:fail", (event) => { const scenario = step(); if (scenario) scenario.failed = text(event); else this.add(event, this.titles(event), "failed", event.duration, text(event)); });
    this.on("test:pending", (event) => { const scenario = step(); if (scenario) scenario.skipped = true; else this.add(event, this.titles(event), "skipped", 0); });
    this.on("hook:end", (event) => { if (event.error && !step()) this.add(event, this.titles(event), "failed", event.duration, text(event)); });
    this.on("runner:end", (event) => {
      if (event.error && this.tests.length === 0) this.add({}, ["The session could not start"], "failed", 0, event.error);
      writeResults(join(process.env.QUALNEXA_RESULTS, "wdio-" + (event.cid || process.pid) + ".xml"), this.tests);
    });
  }
  titles(event) { return [...this.features.map((suite) => suite.title).filter(Boolean), event.title]; }
  add(event, titles, status, duration, error) { this.tests.push({ path: String(event.file || this.specs[0] || "").replace(/^file:\\/\\//, ""), titles, status, seconds: (duration || 0) / 1000, error }); }
}
module.exports = QualnexaReporter;
module.exports.default = QualnexaReporter;
`;

const SCRIPTS = { "cypress-run": CYPRESS, "jest-reporter": JEST, "vitest-reporter": VITEST, "mocha-reporter": MOCHA, "webdriverio-reporter": WEBDRIVERIO };

/** The script in a folder of Qualnexa, never in the project. */
export function nodeScript(name: keyof typeof SCRIPTS): string {
  const directory = join(dataDirectory(), "node");
  // Vitest loads it with the tools of the project, which only read modules.
  const file = join(directory, `${name}.${name === "vitest-reporter" ? "mjs" : "cjs"}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(file, SCRIPTS[name]);
  return file;
}
