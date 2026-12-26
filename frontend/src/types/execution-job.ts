import type {
  ExecutionSelection,
} from "./execution";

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
  stacktrace?: string;
}

export interface ExecutionStepLogSegment {
  text?: string;
  lang?: string;
  code?: string;
}

export interface ExecutionStepResult {
  prefix?: string;
  keyword?: string;
  text?: string;
  status?: "PASSED" | "FAILED" | "SKIPPED" | "FLAKY";
  durationMs?: number;
  logSegments?: ExecutionStepLogSegment[];
}

export interface ExecutionTestResult {
  id: string;
  name: string;
  suite: string;
  status: "PASSED" | "FAILED" | "SKIPPED" | "FLAKY";
  durationMs?: number;
  retries?: number;
  failureType?: string;
  tags: string[];
  failureMessage?: string;
  stacktrace?: string;
  steps?: ExecutionStepResult[];
  /** Planned catalog test this result belongs to, when it could be identified. */
  catalogTestId?: string;
}

export interface ExecutionResult {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  durationMs?: number;
  source: string;
  tests: ExecutionTestResult[];
  failures: ExecutionFailure[];
}

export interface ExecutionArtifact {
  name: string;
  relativePath: string;
  sizeBytes: number;
  /** For an archive: whether it holds an HTML report that can be opened. */
  hasReport?: boolean;
}

/** Canonical status of an execution. */
export type ExecutionJobStatus =
  | "QUEUED"
  | "RUNNING"
  | "PASSED"
  | "FAILED"
  /** The process ended well but no test results prove that tests ran. */
  | "NO_RESULTS"
  | "ERROR"
  | "CANCELLED"
  | "TIMEOUT";

/** Coarse lifecycle view derived from `status` by the backend. */
export type ExecutionLifecycleStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "ERROR"
  | "CANCELLED";

/** Outcome of the tests, derived from the parsed results. */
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

export interface NativeReportReference {
  framework: string;
  reportPath: string;
  featurePath?: string;
}

export type CiProvider = "github" | "gitlab" | "jenkins" | "azure" | "other";

/** Origin of an execution published from a CI pipeline (trigger CI). */
export interface ExecutionCiOrigin {
  provider: CiProvider;
  branch?: string;
  commit?: string;
  commitMessage?: string;
  pipelineUrl?: string;
  buildNumber?: string;
  externalId?: string;
  files?: { results: number; artifacts: number };
}

export interface ExecutionJob {
  id: string;

  ci?: ExecutionCiOrigin;

  planId: string;

  projectId: string;
  projectName: string;

  frameworks: string[];

  environment?: string;

  /** What the plan selected; absent on executions created before 0.6.0. */
  selection?: ExecutionSelection;
  plannedTestCount?: number;

  status: ExecutionJobStatus;

  lifecycleStatus?: ExecutionLifecycleStatus;
  testResultStatus?: ExecutionTestResultStatus;

  trigger: ExecutionTrigger;

  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;

  exitCode?: number;

  error?: string;

  command?: string;

  result?: ExecutionResult;

  artifacts: ExecutionArtifact[];
  /** Its files were deleted for their age. */
  filesExpiredAt?: string;
  nativeReport?: NativeReportReference;
}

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
  lastSeq: number;
  hasMore: boolean;
  finished: boolean;
  /** The log was deleted for its age. */
  expired?: boolean;
}

export interface CustomCommandConfig {
  executable: string;
  arguments: string[];
  workingDirectory?: string;
  environment?: Record<string, string>;
  timeoutMinutes?: number;
}

export interface ExecutionHistoricalPlan {
  id: string;
  projectId: string;
  projectName: string;
  selection: {
    type: "ALL" | "CONTAINER" | "TESTS" | "LABELS";
    containerId?: string;
    testIds?: string[];
    labels?: string[];
    labelMatch?: "ANY" | "ALL";
  };
  environment?: string;
  selectedTests: Array<{
    id: string;
    name: string;
    containerId: string;
    containerName: string;
    containerType: string;
    path: string;
    line?: number;
    labels: string[];
  }>;
  containerCount: number;
  testCount: number;
  frameworks: string[];
  runtimes: string[];
  buildTools: string[];
  status: "READY" | "BLOCKED";
}

export interface ExecutionPreferences {
  projectId: string;
  jdkPath?: string;
  customCommand?: CustomCommandConfig;
}

/** One row of GET /api/executions (no logs, artifact count only). */
export interface ExecutionSummary {
  id: string;
  ci?: ExecutionCiOrigin;
  projectId: string;
  projectName: string;
  frameworks: string[];
  environment?: string;
  selection?: ExecutionSelection;
  plannedTestCount?: number;
  status: ExecutionJobStatus;
  trigger: ExecutionTrigger;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  exitCode?: number;
  /** Counts only: the tests and failures come with the execution itself. */
  result?: Omit<ExecutionResult, "tests" | "failures">;
  error?: string;
  artifactCount: number;
}

export interface ExecutionListPage {
  items: ExecutionSummary[];
  nextCursor?: string;
}
