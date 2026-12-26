export interface ToolStatus {
  id: string;
  displayName: string;
  found: boolean;
  /** Missing, but Qualnexa gets it when a project needs it. */
  prepared?: boolean;
  version?: string;
  error?: string;
}

export interface JdkCandidate {
  path: string;
  version?: string;
  majorVersion?: number;
  vendor?: string;
  isSystemDefault: boolean;
}

export interface DoctorReport {
  tools: ToolStatus[];
  jdks: JdkCandidate[];
  generatedAt: string;
}
