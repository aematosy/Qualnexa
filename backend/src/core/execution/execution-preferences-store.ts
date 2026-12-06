import type {
  ExecutionPreferences,
} from "./model.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

export function getExecutionPreferences(
  projectId: string,
): ExecutionPreferences | undefined {

  const row =
    getDatabase()
      .prepare(
        "SELECT data FROM execution_preferences WHERE project_id = ?",
      )
      .get(projectId) as { data: string } | undefined;

  return row
    ? JSON.parse(row.data) as ExecutionPreferences
    : undefined;
}

export function saveExecutionPreferences(
  value: ExecutionPreferences,
): ExecutionPreferences {

  getDatabase()
    .prepare(
      `INSERT INTO execution_preferences (project_id, data, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (project_id) DO UPDATE SET
         data = excluded.data,
         updated_at = excluded.updated_at`,
    )
    .run(
      value.projectId,
      JSON.stringify(value),
      new Date().toISOString(),
    );

  return value;
}
