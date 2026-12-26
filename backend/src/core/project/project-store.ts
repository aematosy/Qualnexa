import type {
  ProjectManifest,
} from "./model.js";

import {
  all,
  one,
  run,
  transaction,
} from "../../infrastructure/persistence/database.js";

function parseManifest(
  row: unknown,
): ProjectManifest {

  return JSON.parse(
    (row as { manifest: string }).manifest,
  ) as ProjectManifest;
}

/**
 * Saves a project. A project is identified by its source location: saving
 * a location that is already registered keeps the existing id (so its
 * executions and preferences stay attached) and replaces the manifest.
 * Returns the project as stored.
 */
export function saveProject(
  manifest: ProjectManifest,
): Promise<ProjectManifest> {

  return transaction(async () => {
    const existing =
      await one<{ id: string }>(
        "SELECT id FROM projects WHERE location = ?",
        manifest.source.location,
      );

    const stored: ProjectManifest = {
      ...manifest,

      id:
        existing?.id ??
        manifest.id,
    };

    const now =
      new Date().toISOString();

    await run(
      `INSERT INTO projects (id, location, manifest, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         manifest = excluded.manifest,
         updated_at = excluded.updated_at`,
      stored.id,
      stored.source.location,
      JSON.stringify(stored),
      now,
      now,
    );

    return stored;
  }, "projects");
}

export async function listProjects():
  Promise<ProjectManifest[]> {

  return (await all("SELECT manifest FROM projects ORDER BY created_at, position"))
    .map(parseManifest);
}

export async function getProject(
  id: string,
): Promise<ProjectManifest | undefined> {

  const row =
    await one("SELECT manifest FROM projects WHERE id = ?", id);

  return row
    ? parseManifest(row)
    : undefined;
}

export async function clearProjects():
  Promise<void> {

  await run("DELETE FROM projects");
}
