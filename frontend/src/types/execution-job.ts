export interface ExecutionResult {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  durationMs?: number;
  source: string;
}

export interface ExecutionArtifact {
  name: string;
  relativePath: string;
  sizeBytes: number;
}

export type ExecutionJobStatus =
  | "QUEUED"
  | "RUNNING"
  | "PASSED"
  | "FAILED"
  | "ERROR"
  | "CANCELLED"
  | "TIMEOUT";

export type ExecutionTrigger =
  | "MANUAL"
  | "SCHEDULED"
  | "API"
  | "CI"
  | "RETRY";

export interface ExecutionJob {
  id: string;

  planId: string;

  projectId: string;
  projectName: string;

  frameworks: string[];

  environment?: string;

  status: ExecutionJobStatus;

  trigger: ExecutionTrigger;

  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;

  exitCode?: number;

  error?: string;

  command?: string;

  result?: ExecutionResult;

  artifacts: ExecutionArtifact[];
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
}

export interface CustomCommandConfig {
  executable: string;
  arguments: string[];
  workingDirectory?: string;
  environment?: Record<string, string>;
  timeoutMinutes?: number;
}

export interface ExecutionPreferences {
  projectId: string;
  jdkPath?: string;
  customCommand?: CustomCommandConfig;
}
