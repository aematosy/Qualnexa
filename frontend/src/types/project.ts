import type { GitHubLink } from "./github";

export type ProjectSourceType =
  | "LOCAL"
  | "GITHUB"
  | "BITBUCKET"
  /** No local code: results are published from CI pipelines. */
  | "CI";

export type LocalSourceMode =
  | "FOLDER"
  | "ZIP"
  | "PATH";

export type ProjectStatus =
  | "READY"
  | "WARNING"
  | "BLOCKED"
  | "ANALYZING";

export type Project = {
  id: string;
  name: string;
  sourceType: ProjectSourceType;
  repository?: string;
  branch?: string;
  features: number;
  scenarios: number;
  tags: number;
  status: ProjectStatus;
};

export type AddProjectRequest = {
  name: string;
  sourceType: ProjectSourceType;

  repositoryUrl?: string;
  branch?: string;

  authenticationType?: "NONE" | "TOKEN";

  /** CI: the workflow that Qualnexa starts to run it. */
  github?: GitHubLink;

  localMode?: LocalSourceMode;

  localPath?: string;

  localArchive?: File;

  localFiles?: File[];
};
