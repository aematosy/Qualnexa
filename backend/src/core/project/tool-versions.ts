import type { ProjectManifest, RuntimeType } from "./model.js";

/** What someone chose for one run instead of what the project declares: "17", "3.12". */
export type ToolVersions = Partial<Record<RuntimeType, string>>;

/** Only digits: it ends in a command line and in an address. */
export const TOOL_VERSION = /^\d{1,2}(\.\d{1,3}){0,2}$/;

/** The project as that run sees it. Nothing of its folder changes. */
export function withToolVersions(project: ProjectManifest, versions: ToolVersions | undefined): ProjectManifest {
  if (!versions || Object.keys(versions).length === 0) return project;
  return {
    ...project,
    runtimes: project.runtimes.map((runtime) => {
      const version = versions[runtime.type];
      return version && version !== runtime.versionConstraint ? { ...runtime, versionConstraint: version, chosen: true } : runtime;
    }),
  };
}
