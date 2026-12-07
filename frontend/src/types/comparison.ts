import type { ExecutionJobStatus } from "./execution-job";

export type TestStatus = "PASSED" | "FAILED" | "SKIPPED" | "FLAKY";
export type ComparisonDimension = "environment" | "branch";
export type Verdict = "REGRESSION" | "FAILING_BOTH" | "UNSTABLE" | "SLOWER" | "ONLY_B" | "IMPROVED" | "ONLY_A" | "UNCHANGED";

export interface DimensionValue {
  value: string;
  executions: number;
  passRate: number | null;
  avgDurationMs: number | null;
  lastStatus: ExecutionJobStatus;
  lastAt: string;
  lastExecutionId: string;
  daily: Array<{ date: string; executions: number; passRate: number | null }>;
}

export interface SideKpis {
  value: string;
  executions: number;
  passRate: number | null;
  avgDurationMs: number | null;
  tests: number;
  lastExecutionId?: string;
  lastAt?: string;
}

export interface TestSide {
  lastStatus: TestStatus;
  lastAt: string;
  lastExecutionId: string;
  runs: number;
  passRate: number | null;
  medianDurationMs: number | null;
  lastFailureMessage?: string;
}

export interface ComparedTest {
  testKey: string;
  projectId: string;
  projectName: string;
  name: string;
  suite: string;
  verdict: Verdict;
  a?: TestSide;
  b?: TestSide;
}

export interface ComparisonOverview {
  dimension: ComparisonDimension;
  period: { from: string; to: string; days: number };
  values: DimensionValue[];
  comparison?: {
    a: SideKpis;
    b: SideKpis;
    delta: { passRate: number | null; avgDurationMs: number | null };
    counts: Record<Verdict, number>;
    tests: ComparedTest[];
  };
}

export interface TestHistoryEntry {
  executionId: string;
  at: string;
  status: TestStatus;
  durationMs?: number;
  trigger: string;
  ciProvider?: string;
  branch?: string;
  environment?: string;
  message?: string;
  category?: string;
  retries?: number;
}

export interface Breakdown {
  value: string;
  runs: number;
  passRate: number | null;
  lastStatus: TestStatus;
  lastAt: string;
}

export interface TestHistory {
  projectId: string;
  projectName?: string;
  days: number;
  testKey: string;
  test?: { name: string; suite: string; catalogTestId?: string };
  entries: TestHistoryEntry[];
  stats: {
    runs: number;
    passed: number;
    failed: number;
    skipped: number;
    flakyMarks: number;
    passRate: number | null;
    flipRate: number | null;
    avgDurationMs: number | null;
    p95DurationMs: number | null;
    firstSeenAt?: string;
    lastFailedAt?: string;
    lastPassedAt?: string;
    streak?: { outcome: "PASS" | "FAIL" | "SKIP"; count: number };
  };
  byEnvironment: Breakdown[];
  byBranch: Breakdown[];
  failureGroups: Array<{ signature: string; message: string; count: number; lastAt: string; lastExecutionId: string }>;
}

/** What opens the test history panel. */
export interface TestHistoryTarget {
  projectId: string;
  testKey: string;
  name: string;
}
