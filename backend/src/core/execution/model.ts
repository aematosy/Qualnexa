import type { ToolVersions } from "../project/tool-versions.js";
export type ExecutionSelectionType =
  | "ALL"
  | "CONTAINER"
  | "TESTS"
  | "LABELS";

export type LabelMatchMode =
  | "ANY"
  | "ALL";

export interface ExecutionSelection {
  type: ExecutionSelectionType;

  containerId?: string | undefined;

  testIds?: string[] | undefined;

  labels?: string[] | undefined;

  labelMatch?: LabelMatchMode | undefined;

  /**
   * TESTS only: for parametrized scenarios, the lines of the Examples rows
   * to run (by test id). A test without an entry runs every row.
   */
  exampleLines?: Record<string, number[]> | undefined;

}

export interface ExecutionRequest {
  projectId: string;

  selection: ExecutionSelection;

  environment?: string | undefined;

  parameters?: Record<
    string,
    string | number | boolean
  > | undefined;

  /** Versions of the languages for this run only. */
  toolVersions?: ToolVersions | undefined;
}

export interface SelectedTest {
  id: string;
  name: string;

  containerId: string;
  containerName: string;
  containerType: string;

  path: string;
  line?: number | undefined;

  labels: string[];
}

export type ReadinessStatus =
  | "PASS"
  | "WARNING"
  | "BLOCKED";

export interface ReadinessCheck {
  id: string;
  label: string;
  status: ReadinessStatus;
  message: string;
}

export interface ExecutionPlan {
  id: string;

  projectId: string;
  projectName: string;

  selection: ExecutionSelection;

  environment?: string | undefined;

  /** Values for the workflow of a project that runs in GitHub. */
  parameters?: ExecutionRequest["parameters"];

  toolVersions?: ToolVersions | undefined;

  selectedTests: SelectedTest[];

  containerCount: number;
  testCount: number;

  frameworks: string[];
  runtimes: string[];
  buildTools: string[];

  readiness: ReadinessCheck[];

  runtimeSelection?:
    RuntimeSelection | undefined;

  status:
    | "READY"
    | "BLOCKED";
}

/**
 * Runtime installations chosen for an execution at planning time.
 * Undefined values mean the process inherits the backend's environment.
 */
export interface RuntimeSelection {
  javaHome?: string | undefined;

  /** Java version that is not installed and is downloaded before running. */
  missingJava?: number | undefined;
}

/**
 * FAILED: the tests ran and one or more of them failed.
 * ERROR: the execution could not complete for a technical reason
 * (command could not be built, process could not start, the build
 * broke outside the tests, no test results could be determined...).
 * NO_RESULTS: the process ended well but nothing proves that any test ran.
 */
export type ExecutionJobStatus =
  | "QUEUED"
  | "RUNNING"
  | "PASSED"
  | "FAILED"
  | "NO_RESULTS"
  | "ERROR"
  | "CANCELLED"
  | "TIMEOUT";

/**
 * Coarse view of `status` used by the dashboard sections: whether the run
 * finished, broke, or was stopped, independently of test outcomes.
 * Derived from `status`; never set on its own.
 */
export type ExecutionLifecycleStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "ERROR"
  | "CANCELLED";

/** Outcome of the tests themselves, derived from the parsed results. */
export type ExecutionTestResultStatus =
  | "PASSED"
  | "FAILED"
  | "PARTIAL"
  | "NO_RESULTS";

export type ExecutionTrigger =
  | "MANUAL"
  | "SCHEDULED"
  | "API"
  | "CI"
  | "RETRY";

export interface BuildInvocation {
  tasks: string[];

  properties: Record<
    string,
    string
  >;

  arguments: string[];

  testClassFilter?: string[] | undefined;

  /** Extra environment variables for the process (reporters, environment). */
  environment?: Record<string, string> | undefined;
}

/** What Qualnexa provides to a recipe besides the project and the plan. */
export interface InvocationContext {
  /** Per-execution directory where frameworks may write JUnit XML. */
  reportsDirectory: string;
}

export interface ProcessSpecification {
  executable: string;

  arguments: string[];

  workingDirectory: string;

  environment: Record<
    string,
    string
  >;

  timeoutMs?: number | undefined;
}

export interface ProcessOutputChunk {
  stream: "stdout" | "stderr";
  text: string;
}

export type ProcessOutputListener = (
  chunk: ProcessOutputChunk,
) => void;

export interface ProcessHandle {
  pid?: number | undefined;

  kill(
    signal?: "SIGTERM" | "SIGKILL",
  ): void;
}

export type ProcessSpawnListener = (
  handle: ProcessHandle,
) => void;

export interface ProcessResult {
  exitCode: number;

  startedAt: string;

  finishedAt: string;

  timedOut: boolean;
}

export interface ExecutionStepLogSegment {
  text?: string | undefined;
  lang?: string | undefined;
  code?: string | undefined;
}

export interface ExecutionStepResult {
  prefix?: string | undefined;
  keyword?: string | undefined;
  text?: string | undefined;
  status?: "PASSED" | "FAILED" | "SKIPPED" | "FLAKY" | undefined;
  durationMs?: number | undefined;
  logSegments?: ExecutionStepLogSegment[] | undefined;
}

export interface ExecutionTestResult {
  id: string;
  name: string;
  suite: string;
  status:
    | "PASSED"
    | "FAILED"
    | "SKIPPED"
    | "FLAKY";
  durationMs?: number | undefined;
  retries?: number | undefined;
  failureType?: string | undefined;
  tags: string[];
  failureMessage?: string | undefined;
  stacktrace?: string | undefined;
  steps?: ExecutionStepResult[] | undefined;
  /** Id of the planned catalog test this result belongs to, when unambiguous. */
  catalogTestId?: string | undefined;
}

export interface ExecutionFailure {
  testId: string;
  testName: string;
  suite: string;
  category:
    | "ASSERTION"
    | "TIMEOUT"
    | "HTTP_ERROR"
    | "NETWORK"
    | "ELEMENT_NOT_FOUND"
    | "ENVIRONMENT"
    | "CONFIGURATION"
    | "TEST_DATA"
    | "RUNTIME"
    | "BUILD"
    | "UNKNOWN";
  message: string;
  stacktrace?: string | undefined;
}

export interface ExecutionResult {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;

  durationMs?: number | undefined;

  source: string;
  tests: ExecutionTestResult[];
  failures: ExecutionFailure[];
}

export interface ExecutionArtifact {
  name: string;
  /** Separated by `/` on every operating system. */
  relativePath: string;
  sizeBytes: number;
  /** For an archive: whether it holds an HTML report that can be opened. */
  hasReport?: boolean | undefined;
}

export interface NativeReportReference {
  framework: string;
  reportPath: string;
  featurePath?: string | undefined;
}

export interface CustomCommandConfig {
  executable: string;

  arguments: string[];

  workingDirectory?: string | undefined;

  environment?: Record<string, string> | undefined;

  timeoutMinutes?: number | undefined;
}

export interface ExecutionPreferences {
  projectId: string;

  jdkPath?: string | undefined;

  customCommand?: CustomCommandConfig | undefined;
}

export type CiProvider = "github" | "gitlab" | "jenkins" | "azure" | "other";

/** Where an execution published from a CI pipeline came from. */
export interface ExecutionCiOrigin {
  provider: CiProvider;
  branch?: string | undefined;
  commit?: string | undefined;
  commitMessage?: string | undefined;
  pipelineUrl?: string | undefined;
  buildNumber?: string | undefined;
  externalId?: string | undefined;
  /** Files received with the publication. */
  files?: { results: number; artifacts: number } | undefined;
}

export interface ExecutionJob {
  id: string;

  /** Present on executions published from a CI pipeline (trigger CI). */
  ci?: ExecutionCiOrigin | undefined;

  /** The connected computer that runs it, when it is not this machine. */
  runner?: { id: string; name: string } | undefined;

  /** The GitHub Actions run that Qualnexa started for it. */
  github?: { repository: string; runId: number } | undefined;

  planId: string;

  projectId: string;

  projectName: string;

  frameworks: string[];

  environment?: string | undefined;

  /** What someone chose for it, instead of what the project declares. */
  toolVersions?: ToolVersions | undefined;

  /** What the plan selected; absent on executions created before 0.6.0. */
  selection?: ExecutionSelection | undefined;

  /** Tests the plan expected to run. */
  plannedTestCount?: number | undefined;

  /** Canonical status (see ExecutionJobStatus). */
  status: ExecutionJobStatus;

  /** Derived from `status` for the dashboard sections. */
  lifecycleStatus: ExecutionLifecycleStatus;

  /** Derived from the parsed results. */
  testResultStatus?: ExecutionTestResultStatus | undefined;

  trigger: ExecutionTrigger;

  startedAt?: string | undefined;

  finishedAt?: string | undefined;

  durationMs?: number | undefined;

  exitCode?: number | undefined;

  error?: string | undefined;

  command?: string | undefined;

  result?: ExecutionResult | undefined;

  artifacts: ExecutionArtifact[];

  /** When its files were deleted for their age (see the retention settings). */
  filesExpiredAt?: string | undefined;

  nativeReport?: NativeReportReference | undefined;
}

/**
 * One line of an execution's log. `system` entries are written by Qualnexa
 * itself (queued, command, exit code, final status...); the others are
 * the process output. `seq` starts at 1 and increases by one per entry.
 */
export type ExecutionLogStream =
  | "stdout"
  | "stderr"
  | "system";

export interface ExecutionLogEntry {
  seq: number;

  timestamp: string;

  stream: ExecutionLogStream;

  text: string;
}

export interface ExecutionLogPage {
  executionId: string;

  entries: ExecutionLogEntry[];

  /** Last seq returned, or the requested `after` when nothing is new. */
  lastSeq: number;

  hasMore: boolean;

  finished: boolean;

  /** The log was deleted for its age. */
  expired?: boolean | undefined;
}

/** One row of the execution history: the job without heavy fields. */
export interface ExecutionSummary {
  id: string;

  ci?: ExecutionCiOrigin | undefined;

  projectId: string;
  projectName: string;

  frameworks: string[];

  environment?: string | undefined;

  selection?: ExecutionSelection | undefined;

  plannedTestCount?: number | undefined;

  status: ExecutionJobStatus;

  trigger: ExecutionTrigger;

  createdAt: string;

  startedAt?: string | undefined;

  finishedAt?: string | undefined;

  durationMs?: number | undefined;

  exitCode?: number | undefined;

  /** Counts only: the tests and failures are in GET /api/executions/jobs/:id. */
  result?: Omit<ExecutionResult, "tests" | "failures"> | undefined;

  error?: string | undefined;

  artifactCount: number;
}

export interface ExecutionListPage {
  items: ExecutionSummary[];

  /** Opaque cursor for the next page; absent when there are no more. */
  nextCursor?: string | undefined;
}
