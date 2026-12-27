import { keepWhatFits } from "../storage/keep-what-fits.js";
import { inTurn, requireRoomForRun } from "../workspaces/limits.js";
import type {
  WorkspaceId,
} from "../workspaces/workspace.js";

import {
  isUniqueViolation,
} from "../../infrastructure/persistence/database.js";

import {
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
} from "node:fs/promises";

import {
  randomUUID,
} from "node:crypto";

import {
  basename,
  join,
} from "node:path";

import type {
  TestResultLinker,
} from "../execution/contracts.js";

import type {
  CiProvider,
  ExecutionArtifact,
  ExecutionJob,
  ExecutionResult,
  SelectedTest,
} from "../execution/model.js";

import {
  findExecutionByExternalId,
  getLiveExecutionJob,
  isActiveStatus,
  listActiveExecutionJobsOfAnySpace,
  saveExecutionJob,
} from "../execution/execution-store.js";

import {
  appendLogEntries,
} from "../execution/execution-log-store.js";

import {
  gitHubRunOf,
} from "../github/github-run-service.js";

import {
  emitExecutionFinished,
} from "../execution/execution-events.js";

import {
  allTestsSkipped,
  describeSkippedTests,
  describeUnreadableReports,
} from "../execution/execution-outcome.js";

import {
  linkTestResults,
} from "../execution/result-linking.js";

import {
  getProjectOfAnySpace,
  workspaceOfProject,
} from "../project/project-store.js";

import type {
  ProjectManifest,
} from "../project/model.js";

import {
  reportsDirectoryFor,
} from "../../config/reports-dir.js";

import {
  artifactsDirectoryFor,
} from "../../config/artifacts-dir.js";

import {
  storeExecutionFiles,
} from "../storage/storage-keeper.js";

import {
  parseJunitXmlResults,
} from "../../results/junit-xml-results-parser.js";

import {
  withKarateDetails,
} from "../../results/karate-report.js";

import {
  inspectReportArchive,
  type PublishedReport,
} from "../../results/report-archive.js";

import {
  parseAllureResults,
} from "../../results/allure-results-parser.js";

import {
  isCucumberJson,
  parseCucumberJson,
} from "../../results/cucumber-json-results-parser.js";

import {
  isPlaywrightJson,
  parsePlaywrightJson,
} from "../../results/playwright-json-results-parser.js";

import {
  readFile,
} from "node:fs/promises";

/** Allure helper files published next to `*-result.json`: not reports themselves. */
const ALLURE_AUXILIARY = /-(container|attachment)\.json$/i;

interface JsonReports {
  cucumber: Parameters<typeof parseCucumberJson>[0];
  playwright: Parameters<typeof parsePlaywrightJson>[0];
  recognised: string[];
  ignored: string[];
}

/** Classifies the published JSON files by content (Allure is read by its own parser). */
async function classifyJson(directory: string, files: string[]): Promise<JsonReports> {
  const reports: JsonReports = { cucumber: [], playwright: [], recognised: [], ignored: [] };

  for (const file of files) {
    if (/-result\.json$/i.test(file)) {
      reports.recognised.push(file);
      continue;
    }
    if (ALLURE_AUXILIARY.test(file)) continue;

    try {
      const document: unknown = JSON.parse(await readFile(join(directory, file), "utf8"));
      if (isCucumberJson(document)) {
        reports.cucumber.push(document);
        reports.recognised.push(file);
      } else if (isPlaywrightJson(document)) {
        reports.playwright.push(document);
        reports.recognised.push(file);
      } else {
        reports.ignored.push(file);
      }
    } catch {
      reports.ignored.push(file);
    }
  }

  return reports;
}

export class IngestionError extends Error {}

export interface IngestMetadata {
  branch?: string | undefined;
  commit?: string | undefined;
  commitMessage?: string | undefined;
  environment?: string | undefined;
  ciProvider: CiProvider;
  pipelineUrl?: string | undefined;
  buildNumber?: string | undefined;
  startedAt?: string | undefined;
  finishedAt?: string | undefined;
  framework?: string | undefined;
  externalId?: string | undefined;
  analyze?: boolean | undefined;
}

export interface IngestOutcome {
  executionId: string;
  status: ExecutionJob["status"];
  duplicate: boolean;
  tests?: { total: number; passed: number; failed: number; skipped: number; flaky: number } | undefined;
  error?: string | undefined;
  url: string;
  analysis?: { id?: string; status: string; message?: string } | undefined;
}

/** Triage hook (AI Insights); optional so ingestion works without it. */
export interface TriageStarter {
  startExecutionTriage(workspace: WorkspaceId, executionId: string): Promise<{ id: string; status: string }>;
}

const PROVIDER_LABEL: Record<CiProvider, string> = {
  github: "GitHub Actions",
  gitlab: "GitLab CI",
  jenkins: "Jenkins",
  azure: "Azure Pipelines",
  other: "CI",
};

const FRAMEWORK_NAMES: Record<string, string> = {
  playwright: "Playwright", pytest: "Pytest", karate: "Karate", serenity: "Serenity BDD", cucumber: "Cucumber",
  cypress: "Cypress", junit: "JUnit", testng: "TestNG", jest: "Jest", selenium: "Selenium", allure: "Allure",
};

const MAX_LOG_CHARS = 4_000;

/**
 * The published report keeps every request and response. The database only
 * keeps those of the failed steps, cut to what is read at a glance.
 */
export function withoutLongLogs(result: ExecutionResult): ExecutionResult {
  const cut = (text: string | undefined) => text && text.length > MAX_LOG_CHARS ? `${text.slice(0, MAX_LOG_CHARS)}\n… (complete in the HTML report)` : text;
  return {
    ...result,
    tests: result.tests.map((test) => test.steps ? {
      ...test,
      steps: test.steps.map((step) => ({
        ...step,
        logSegments: step.status === "FAILED" ? step.logSegments?.map((segment) => ({ ...segment, text: cut(segment.text), code: cut(segment.code) })) : undefined,
      })),
    } : test),
  };
}

/** Where uploaded files of one execution are kept (inside its reports directory). */
export function ingestDirectoryFor(executionId: string): string {
  return join(reportsDirectoryFor(executionId), "ingest");
}

function catalogTests(project: ProjectManifest): SelectedTest[] {
  return project.testCatalog.containers.flatMap((container) =>
    container.tests.map((test) => ({
      id: test.id,
      name: test.name,
      containerId: container.id,
      containerName: container.name,
      containerType: container.vocabulary.container,
      path: test.path,
      line: test.line,
      labels: [...new Set([...container.labels, ...test.labels])],
    })),
  );
}

function merge(results: (ExecutionResult | undefined)[]): ExecutionResult | undefined {
  const present = results.filter((result): result is ExecutionResult => result !== undefined);

  if (present.length <= 1) {
    return present[0];
  }

  return {
    total: present.reduce((sum, result) => sum + result.total, 0),
    passed: present.reduce((sum, result) => sum + result.passed, 0),
    failed: present.reduce((sum, result) => sum + result.failed, 0),
    skipped: present.reduce((sum, result) => sum + result.skipped, 0),
    flaky: present.reduce((sum, result) => sum + result.flaky, 0),
    durationMs: present.reduce((sum, result) => sum + (result.durationMs ?? 0), 0),
    source: present.map((result) => result.source).join("+"),
    tests: present.flatMap((result) => result.tests),
    failures: present.flatMap((result) => result.failures),
  };
}

function validDate(value: string | undefined): string | undefined {
  return value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}

/**
 * Turns results published by a CI pipeline into a regular Execution
 * (trigger CI): JUnit XML and Allure files are parsed with the same rules as
 * local runs, linked to the project's catalog when it has one, and stored.
 */
export class IngestionService {
  /** Executions started from Qualnexa whose results are being stored. */
  private readonly completing = new Set<string>();

  constructor(
    private readonly linkers: TestResultLinker[] = [],
    private readonly triage?: TriageStarter,
  ) {}

  /** Returns the execution an earlier publication with this external id created. */
  async existing(projectId: string, externalId: string | undefined): Promise<ExecutionJob | undefined> {
    return externalId ? await findExecutionByExternalId(projectId, externalId) : undefined;
  }

  /** A new execution id and the directory where its uploaded files go. */
  async allocate(): Promise<{ executionId: string; directory: string }> {
    const executionId = randomUUID();
    const directory = ingestDirectoryFor(executionId);
    await mkdir(directory, { recursive: true });
    return { executionId, directory };
  }

  async discard(executionId: string): Promise<void> {
    await rm(reportsDirectoryFor(executionId), { recursive: true, force: true });
  }

  outcomeOf(job: ExecutionJob, duplicate: boolean, analysis?: IngestOutcome["analysis"]): IngestOutcome {
    return {
      executionId: job.id,
      status: job.status,
      duplicate,
      tests: job.result ? { total: job.result.total, passed: job.result.passed, failed: job.result.failed, skipped: job.result.skipped, flaky: job.result.flaky } : undefined,
      error: job.error,
      url: `/#/reports/${job.id}`,
      analysis,
    };
  }

  /**
   * Parses the files already written in the execution's ingest directory and
   * stores the execution. When Qualnexa started that run of GitHub, they are
   * the results of the execution that is waiting for them.
   */
  async complete(projectId: string, executionId: string, metadata: IngestMetadata): Promise<IngestOutcome> {
    const run = metadata.ciProvider === "github" ? gitHubRunOf(metadata) : undefined;
    const waiting = run === undefined ? undefined : listActiveExecutionJobsOfAnySpace()
      .find((job) => job.projectId === projectId && job.github?.runId === run && !this.completing.has(job.id));
    if (!waiting) {
      const workspace = await workspaceOfProject(projectId);
      return inTurn(workspace, async () => {
        await requireRoomForRun(workspace, { atOnce: false });
        return this.store(projectId, executionId, metadata);
      });
    }

    this.completing.add(waiting.id);
    try {
      await rm(reportsDirectoryFor(waiting.id), { recursive: true, force: true });
      await rename(reportsDirectoryFor(executionId), reportsDirectoryFor(waiting.id));
      return await this.store(projectId, waiting.id, metadata);
    } finally {
      this.completing.delete(waiting.id);
    }
  }

  private async store(projectId: string, executionId: string, metadata: IngestMetadata): Promise<IngestOutcome> {
    const project = await getProjectOfAnySpace(projectId);

    if (!project) {
      throw new IngestionError("The token's project no longer exists.");
    }

    const directory = ingestDirectoryFor(executionId);
    const files = await readdir(directory).catch(() => [] as string[]);
    const xmlFiles = files.filter((file) => /\.xml$/i.test(file));
    const json = await classifyJson(directory, files.filter((file) => /\.json$/i.test(file)));
    const resultFiles = [...xmlFiles, ...json.recognised];
    const archives = files.filter((file) => /\.zip$/i.test(file));

    if (resultFiles.length === 0) {
      throw new IngestionError(json.ignored.length > 0
        ? `No recognised result files (ignored: ${json.ignored.slice(0, 5).join(", ")}). Send JUnit XML, Allure *-result.json, Cucumber JSON or Playwright JSON.`
        : "No result files: send JUnit XML (*.xml), Allure results (*-result.json), Cucumber JSON or Playwright JSON.");
    }

    const unreadable = new Map<string, string>();

    const reports = new Map<string, PublishedReport>();
    for (const archive of archives) reports.set(archive, await inspectReportArchive(join(directory, archive)));

    const junit = xmlFiles.length > 0
      ? await parseJunitXmlResults([], undefined, [directory], (file, reason) => unreadable.set(file, reason))
      : undefined;

    const parsed = merge([
      junit && withoutLongLogs(withKarateDetails(junit, [...reports.values()].flatMap((report) => report.karate))),
      await parseAllureResults(directory),
      parseCucumberJson(json.cucumber),
      parsePlaywrightJson(json.playwright),
    ]);

    const frameworkIds = metadata.framework
      ? [metadata.framework.toLowerCase()]
      : project.frameworks.map((framework) => framework.id);

    const result = parsed
      ? linkTestResults(parsed, catalogTests(project), frameworkIds, this.linkers)
      : undefined;

    // Same rules as local runs: failing tests -> FAILED; reports without
    // tests, or with every test skipped -> NO_RESULTS; nothing readable, or
    // only part of it -> ERROR.
    const status: ExecutionJob["status"] = result && result.failed > 0
      ? "FAILED"
      : !result || unreadable.size > 0
        ? "ERROR"
        : result.total === 0 || allTestsSkipped(result) ? "NO_RESULTS" : "PASSED";

    const error = unreadable.size > 0
      ? describeUnreadableReports([...unreadable.keys()])
      : !result
        ? "No test results could be read from the published files."
        : status === "NO_RESULTS"
          ? result.total === 0 ? "The published reports contain no tests." : describeSkippedTests(result)
          : undefined;

    const artifacts: ExecutionArtifact[] = [];

    for (const archive of archives) {
      const destination = artifactsDirectoryFor(executionId);
      await mkdir(destination, { recursive: true });
      await copyFile(join(directory, archive), join(destination, basename(archive)));
      artifacts.push({ name: basename(archive), relativePath: basename(archive), sizeBytes: (await stat(join(destination, archive))).size, hasReport: reports.get(archive)?.hasReport ?? false });
    }

    const now = new Date().toISOString();
    const finishedAt = validDate(metadata.finishedAt) ?? now;
    const startedAt = validDate(metadata.startedAt)
      ?? (result?.durationMs ? new Date(Date.parse(finishedAt) - result.durationMs).toISOString() : finishedAt);

    // Read now: following it may have updated it meanwhile.
    const live = getLiveExecutionJob(executionId);
    const waiting = live && isActiveStatus(live.status) ? live : undefined;
    const beganAt = waiting?.startedAt ?? startedAt;

    const job: ExecutionJob = {
      planId: "ci",
      trigger: "CI",
      ...waiting,
      id: executionId,
      projectId: project.id,
      projectName: project.name,
      frameworks: metadata.framework
        ? [FRAMEWORK_NAMES[metadata.framework.toLowerCase()] ?? metadata.framework]
        : project.frameworks.map((framework) => framework.displayName),
      environment: metadata.environment ?? waiting?.environment,
      status,
      lifecycleStatus: "COMPLETED",
      startedAt: beganAt,
      finishedAt,
      durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(beganAt)),
      result,
      error,
      artifacts: await keepWhatFits(await workspaceOfProject(project.id), executionId, artifacts),
      ci: {
        provider: metadata.ciProvider,
        branch: metadata.branch,
        commit: metadata.commit,
        commitMessage: metadata.commitMessage,
        pipelineUrl: metadata.pipelineUrl,
        buildNumber: metadata.buildNumber,
        externalId: metadata.externalId,
        files: { results: resultFiles.length, artifacts: archives.length },
      },
    };

    const origin = [metadata.branch, metadata.commit?.slice(0, 7)].filter(Boolean).join(" @ ");
    appendLogEntries(executionId, [
      { stream: "system", text: `Published from ${PROVIDER_LABEL[metadata.ciProvider]}${origin ? ` (${origin})` : ""}${metadata.buildNumber ? `, build ${metadata.buildNumber}` : ""}.` },
      ...(metadata.pipelineUrl ? [{ stream: "system" as const, text: `Pipeline: ${metadata.pipelineUrl}` }] : []),
      { stream: "system", text: `Files: ${resultFiles.length} result file(s), ${archives.length} artifact(s).` },
      ...json.ignored.map((file) => ({ stream: "system" as const, text: `Ignored ${file}: not a recognised report format (JUnit XML, Allure, Cucumber JSON, Playwright JSON).` })),
      ...[...unreadable].map(([file, reason]) => ({ stream: "system" as const, text: `Damaged result file ${file}: ${reason}.` })),
      {
        stream: "system",
        text: result
          ? `Results: ${result.total} tests, ${result.passed} passed, ${result.failed} failed, ${result.skipped} skipped (${result.source}).`
          : "Results: no test reports could be read.",
      },
      { stream: "system", text: `Finished: ${status}${error ? ` — ${error}` : ""}` },
    ]);

    try {
      await saveExecutionJob(job);
    } catch (cause) {
      // Two publications with the same external id raced: keep the first one.
      if (!isUniqueViolation(cause)) throw cause;
      const winner = await this.existing(project.id, metadata.externalId);
      if (winner) {
        await this.discard(executionId);
        return this.outcomeOf(winner, true);
      }
      throw cause;
    }

    // The disk of the server may not survive a deploy: the pipeline waits for its files.
    await storeExecutionFiles(job);
    emitExecutionFinished(job);

    let analysis: IngestOutcome["analysis"];

    if (metadata.analyze && (status === "FAILED" || status === "ERROR")) {
      if (!this.triage) {
        analysis = { status: "UNAVAILABLE", message: "AI analysis is not available." };
      } else {
        try {
          const started = await this.triage.startExecutionTriage(await workspaceOfProject(project.id), executionId);
          analysis = { id: started.id, status: started.status };
        } catch (cause) {
          analysis = { status: "NOT_STARTED", message: cause instanceof Error ? cause.message : "AI analysis could not start." };
        }
      }
    }

    return this.outcomeOf(job, false, analysis);
  }
}
