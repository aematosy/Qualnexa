import type {
  ProjectManifest,
} from "./model.js";

import {
  all,
  one,
  run,
  transaction,
} from "../../infrastructure/persistence/database.js";

import {
  requireRoomForProject,
} from "../workspaces/limits.js";

import {
  INITIAL_WORKSPACE,
  type WorkspaceId,
} from "../workspaces/workspace.js";

function parseManifest(
  row: { manifest: string },
): ProjectManifest {
  return JSON.parse(row.manifest) as ProjectManifest;
}

/**
 * Saves a project of a space. A project is identified by its source location:
 * saving one that the space already has keeps the existing id (so its
 * executions and preferences stay attached) and replaces the manifest.
 * Returns the project as stored. Fails when the space has no room for one more.
 */
export function saveProject(
  workspace: WorkspaceId,
  manifest: ProjectManifest,
): Promise<ProjectManifest> {
  return transaction(async () => {
    const existing =
      await one<{ id: string; manifest: string }>(
        "SELECT id, manifest FROM projects WHERE workspace_id = ? AND location = ?",
        workspace,
        manifest.source.location,
      );

    // New, or shared again: it takes a place.
    if (manifest.available !== false && (!existing || parseManifest(existing).available === false)) {
      await requireRoomForProject(workspace);
    }

    const stored: ProjectManifest = {
      ...manifest,
      id:
        existing?.id ??
        manifest.id,
    };

    const now =
      new Date().toISOString();

    const written = await run(
      `INSERT INTO projects (id, workspace_id, location, manifest, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         manifest = excluded.manifest,
         updated_at = excluded.updated_at
       WHERE projects.workspace_id = excluded.workspace_id`,
      stored.id,
      workspace,
      stored.source.location,
      JSON.stringify(stored),
      now,
      now,
    );
    if (written === 0) throw new Error("The project belongs to another space.");

    return stored;
  }, "projects");
}

export async function listProjects(
  workspace: WorkspaceId,
): Promise<ProjectManifest[]> {
  return (await all<{ manifest: string }>("SELECT manifest FROM projects WHERE workspace_id = ? ORDER BY created_at, position", workspace))
    .map(parseManifest);
}

export async function getProject(
  workspace: WorkspaceId,
  id: string,
): Promise<ProjectManifest | undefined> {
  const row =
    await one<{ manifest: string }>("SELECT manifest FROM projects WHERE id = ? AND workspace_id = ?", id, workspace);

  return row
    ? parseManifest(row)
    : undefined;
}

/**
 * For work without a session (a publication of CI, a run in progress), which
 * already knows the project by a key or an execution of its own. Never for
 * an id that comes in a request.
 */
export async function getProjectOfAnySpace(
  id: string,
): Promise<ProjectManifest | undefined> {
  const row =
    await one<{ manifest: string }>("SELECT manifest FROM projects WHERE id = ?", id);

  return row
    ? parseManifest(row)
    : undefined;
}

/**
 * Whose project it is. One that is not stored is of whoever installed
 * Qualnexa: the Agent runs projects that only its cloud has stored.
 */
export async function workspaceOfProject(
  id: string,
): Promise<WorkspaceId> {
  return (await one<{ workspace_id: WorkspaceId }>("SELECT workspace_id FROM projects WHERE id = ?", id))?.workspace_id ?? INITIAL_WORKSPACE;
}

export async function clearProjects():
  Promise<void> {
  await run("DELETE FROM projects");
}
