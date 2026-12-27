export type ProjectSourceType =
  | "LOCAL_PATH"
  | "LOCAL_UPLOAD"
  | "GIT"
  /** No code here: results arrive only from CI pipelines (ingestion). */
  | "CI"
  /** The code is on a connected computer, which runs it (see core/runners). */
  | "RUNNER";

export interface ProjectSourceDescriptor {
  type: ProjectSourceType;
  location: string;
  provider?: string | undefined;
  branch?: string | undefined;
  commit?: string | undefined;
}

export type RuntimeType =
  | "JAVA"
  | "NODE"
  | "PYTHON"
  | "DOTNET"
  | "OTHER";

export interface RuntimeRequirement {
  type: RuntimeType;
  versionConstraint?: string | undefined;
  source?: string | undefined;
  /** Someone chose this version for the run: it is not only what the project accepts. */
  chosen?: boolean | undefined;
}

export interface BuildToolDescriptor {
  type: string;
  versionConstraint?: string | undefined;
  wrapperAvailable: boolean;

  /**
   * Absolute build output directory when the project moves it away from
   * the tool's default (e.g. Maven `<build><directory>`). Reports such as
   * JUnit XML are also searched there.
   */
  outputDirectory?: string | undefined;
}

export interface CatalogVocabulary {
  container: string;
  test: string;
  label: string;
}

export interface TestSelectorDescriptor {
  id: string;
  displayName: string;
  kind: string;
}

export interface EnvironmentDescriptor {
  id: string;
  displayName: string;

  source?: string | undefined;

  isDefault?: boolean | undefined;
}

export interface FrameworkDescriptor {
  id: string;
  displayName: string;
  version?: string | undefined;

  capabilities: string[];

  vocabulary: CatalogVocabulary;

  selectors: TestSelectorDescriptor[];

  /** Labels whose tests the framework itself never runs (e.g. Karate's @ignore). */
  skippedLabels?: string[] | undefined;
}

export interface TestCaseDescriptor {
  id: string;
  name: string;
  path: string;

  line?: number | undefined;

  labels: string[];
}

export interface TestContainerDescriptor {
  id: string;

  frameworkId: string;

  name: string;
  path: string;

  vocabulary: CatalogVocabulary;

  labels: string[];

  tests: TestCaseDescriptor[];
}

export interface TestCatalog {
  containers: TestContainerDescriptor[];

  labels: string[];

  selectors: TestSelectorDescriptor[];

  testCount: number;
}


export interface ExecutionParameterBinding {
  parameterId: string;

  target:
    | "PROPERTY"
    | "ENVIRONMENT_VARIABLE"
    | "ARGUMENT";

  targetName?: string | undefined;
}

export interface ExecutionProfileDescriptor {
  id: string;

  providerId: string;

  buildToolId: string;

  tasks: string[];

  fixedArguments: string[];

  parameterBindings:
    ExecutionParameterBinding[];

  source?: string | undefined;
}
/** The GitHub Actions workflow that runs the tests of a project. */
export interface GitHubLink {
  /** `owner/name`. */
  repository: string;
  /** File name inside `.github/workflows`. */
  workflow: string;
  branch: string;
  /** Without it only administrators start it. */
  membersCanRun: boolean;
}

export interface ProjectManifest {
  github?: GitHubLink | undefined;

  id: string;
  name: string;

  source: ProjectSourceDescriptor;

  runtimes: RuntimeRequirement[];

  buildTools: BuildToolDescriptor[];

  frameworks: FrameworkDescriptor[];

  testCatalog: TestCatalog;

  environments: EnvironmentDescriptor[];

  executionProfiles:
    ExecutionProfileDescriptor[];

  inspectionStatus:
    | "INSPECTED"
    | "PARTIAL"
    | "UNSUPPORTED"
    | "FAILED";

  /** When the code was last inspected (registration or re-scan). Absent on older projects. */
  inspectedAt?: string | undefined;

  /** False when the connected computer no longer shares it: only its history is left. */
  available?: boolean | undefined;
}
