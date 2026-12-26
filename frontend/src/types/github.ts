/** The GitHub Actions workflow that runs the tests of a project. */
export interface GitHubLink {
  repository: string;
  workflow: string;
  branch: string;
  membersCanRun: boolean;
}

export interface GitHubRepository { name: string; defaultBranch: string }

export interface GitHubWorkflow { file: string; name: string; runnable: boolean; publishes: boolean }

export interface WorkflowInput {
  name: string;
  description?: string;
  type: "string" | "choice" | "boolean" | "number" | "environment";
  options?: string[];
  default?: string;
  required: boolean;
}
