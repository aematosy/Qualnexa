import { readdir } from "node:fs/promises";

import type { BuildToolDetector, ProjectWorkspace, RuntimeDetector } from "../core/inspection/contracts.js";
import type { BuildToolDescriptor, RuntimeRequirement } from "../core/project/model.js";

/** Languages that Qualnexa runs with the tools of the computer: it does not prepare them. */
const TOOLS: { file: RegExp; runtime: RuntimeRequirement; tool: string }[] = [
  { file: /\.(slnx?|(cs|fs|vb)proj)$/, runtime: { type: "DOTNET" }, tool: "DOTNET" },
  { file: /^go\.mod$/, runtime: { type: "OTHER", versionConstraint: "Go" }, tool: "GO" },
  { file: /^Gemfile$/, runtime: { type: "OTHER", versionConstraint: "Ruby" }, tool: "BUNDLER" },
  { file: /^composer\.json$/, runtime: { type: "OTHER", versionConstraint: "PHP" }, tool: "COMPOSER" },
];

const present = async ({ root }: ProjectWorkspace) => {
  const names = await readdir(root).catch(() => []);
  return TOOLS.filter(({ file }) => names.some((name) => file.test(name)));
};

export class OtherRuntimeDetector implements RuntimeDetector {
  async detect(workspace: ProjectWorkspace): Promise<RuntimeRequirement[]> {
    return (await present(workspace)).map(({ runtime }) => ({ ...runtime }));
  }
}

export class OtherBuildToolDetector implements BuildToolDetector {
  async detect(workspace: ProjectWorkspace): Promise<BuildToolDescriptor[]> {
    return (await present(workspace)).map(({ tool }) => ({ type: tool, wrapperAvailable: false }));
  }
}
