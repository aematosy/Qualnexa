import type {
  ProjectManifest,
} from "./model.js";

import {
  getDatabase,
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
): ProjectManifest {

  const db =
    getDatabase();

  const existing =
    db.prepare(
      "SELECT id FROM projects WHERE location = ?",
    ).get(
      manifest.source.location,
    ) as { id: string } | undefined;

  const stored: ProjectManifest = {
    ...manifest,

    id:
      existing?.id ??
      manifest.id,
  };

  const now =
    new Date().toISOString();

  db.prepare(
    `INSERT INTO projects (id, location, manifest, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       manifest = excluded.manifest,
       updated_at = excluded.updated_at`,
  ).run(
    stored.id,
    stored.source.location,
    JSON.stringify(stored),
    now,
    now,
  );

  return stored;
}

export function listProjects():
  ProjectManifest[] {

  return getDatabase()
    .prepare(
      "SELECT manifest FROM projects ORDER BY created_at, rowid",
    )
    .all()
    .map(parseManifest);
}

export function getProject(
  id: string,
): ProjectManifest | undefined {

  const row =
    getDatabase()
      .prepare(
        "SELECT manifest FROM projects WHERE id = ?",
      )
      .get(id);

  return row
    ? parseManifest(row)
    : undefined;
}

export function clearProjects():
  void {

  getDatabase()
    .prepare("DELETE FROM projects")
    .run();
}
