import type {
  ExecutionSelection,
} from "./execution";

import type {
  ExecutionFailure,
  ExecutionJobStatus,
  ExecutionTrigger,
} from "./execution-job";

/** GET /api/analytics/dashboard — computed by the backend from stored executions. */
export type DashboardPeriod = 7 | 14 | 30;

export interface PeriodKpis {
  executions: number;
  finished: number;
  passed: number;
  failed: number;
  errors: number;
  cancelled: number;
  noResults: number;
  passRate: number | null;
  failureRate: number | null;
  errorRate: number | null;
  testsExecuted: number;
  testsPassed: number;
  testsFailed: number;
  testPassRate: number | null;
  avgDurationMs: number | null;
}

export interface DailyPoint {
  date: string;
  executions: number;
  passed: number;
  failed: number;
  errors: number;
  cancelled: number;
  noResults: number;
  testsPassed: number;
  testsFailed: number;
  avgDurationMs: number | null;
}

export interface ExecutionBrief {
  id: string;
  projectId: string;
  projectName: string;
  status: ExecutionJobStatus;
  trigger: ExecutionTrigger;
  selection?: ExecutionSelection;
  environment?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  plannedTestCount?: number;
  tests?: { total: number; passed: number; failed: number; skipped: number };
  error?: string;
}

export interface ProjectHealth {
  projectId: string;
  projectName: string;
  frameworks: string[];
  catalogTests: number;
  executions: number;
  passRate: number | null;
  previousPassRate: number | null;
  avgDurationMs: number | null;
  recentStatuses: ExecutionJobStatus[];
  lastExecution?: ExecutionBrief;
  unstable: { total: number; tests: TestInsight[] };
}

export interface TestInsight {
  key: string;
  projectId: string;
  projectName: string;
  /** Identity of the test within its project (test history). */
  testKey: string;
  catalogTestId?: string;
  name: string;
  suite: string;
  runs: number;
  passes: number;
  failures: number;
  flakyMarks: number;
  lastFailedAt?: string;
  lastFailureMessage?: string;
  lastFailureCategory?: ExecutionFailure["category"];
  lastExecutionId: string;
}

export interface DashboardOverview {
  generatedAt: string;
  period: { days: DashboardPeriod; tzOffsetMinutes: number; from: string; to: string };
  kpis: PeriodKpis;
  previous: PeriodKpis;
  daily: DailyPoint[];
  active: ExecutionBrief[];
  projects: ProjectHealth[];
  failingTests: TestInsight[];
  flakyTests: TestInsight[];
  failureCategories: { category: ExecutionFailure["category"]; count: number }[];
  recent: ExecutionBrief[];
  catalog: { projects: number; containers: number; tests: number; labels: number; testsExercised: number };
}
