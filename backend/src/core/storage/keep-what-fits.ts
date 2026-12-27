import { rm } from "node:fs/promises";
import { join } from "node:path";

import { artifactsDirectoryFor } from "../../config/artifacts-dir.js";
import { appendLogEntries } from "../execution/execution-log-store.js";
import type { ExecutionArtifact } from "../execution/model.js";
import { filesThatFit } from "../workspaces/limits.js";
import type { WorkspaceId } from "../workspaces/workspace.js";

/** Removes the files of a run that no longer fit in its space, and says so in its log. Returns the ones that stay. */
export async function keepWhatFits(workspace: WorkspaceId, executionId: string, artifacts: ExecutionArtifact[]): Promise<ExecutionArtifact[]> {
  const { kept, left } = await filesThatFit(workspace, artifacts);
  if (left.length === 0) return kept;
  for (const artifact of left) await rm(join(artifactsDirectoryFor(executionId), artifact.relativePath), { force: true });
  appendLogEntries(executionId, [{ stream: "system", text: `Not kept, because the storage of your space is full: ${left.map((artifact) => artifact.name).join(", ")}. See Settings → Usage.` }]);
  return kept;
}
