export type ExecutionSelection =
  | {
      type: "ALL";
    }
  | {
      type: "CONTAINER";
      containerId: string;
    }
  | {
      type: "TESTS";
      testIds: string[];
      /** Lines of the Examples rows to run, by test id (parametrized scenarios). */
      exampleLines?: Record<string, number[]>;
    }
  | {
      type: "LABELS";
      labels: string[];
      labelMatch: "ANY" | "ALL";
      containerId?: string;
    };

/** Values for the workflow of a project that runs in GitHub. */
export type ExecutionParameters = Record<string, string>;

export interface SelectedTest {
  id: string;
  name: string;

  containerId: string;
  containerName: string;
  containerType: string;

  path: string;
  line?: number;

  labels: string[];
}

export interface ReadinessCheck {
  id: string;
  label: string;

  status:
    | "PASS"
    | "WARNING"
    | "BLOCKED";

  message: string;
}

/** Versions of the languages for one run: { JAVA: "17" }. */
export type ToolVersions = Record<string, string>;

export interface ExecutionPlan {
  id: string;

  projectId: string;
  projectName: string;

  selection: ExecutionSelection;

  environment?: string;

  toolVersions?: ToolVersions;

  selectedTests: SelectedTest[];

  containerCount: number;
  testCount: number;

  frameworks: string[];
  runtimes: string[];
  buildTools: string[];

  readiness: ReadinessCheck[];

  runtimeSelection?: {
    javaHome?: string;
  };

  status:
    | "READY"
    | "BLOCKED";
}