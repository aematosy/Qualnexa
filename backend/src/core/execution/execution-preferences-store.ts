import type {
  ExecutionPreferences,
} from "./model.js";

import {
  one,
  run,
} from "../../infrastructure/persistence/database.js";

export async function getExecutionPreferences(
  projectId: string,
): Promise<ExecutionPreferences | undefined> {

  const row =
    await one("SELECT data FROM execution_preferences WHERE project_id = ?", projectId) as { data: string } | undefined;

  return row
    ? JSON.parse(row.data) as ExecutionPreferences
    : undefined;
}

export async function saveExecutionPreferences(
  value: ExecutionPreferences,
): Promise<ExecutionPreferences> {

  await run(`INSERT INTO execution_preferences (project_id, data, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (project_id) DO UPDATE SET
         data = excluded.data,
         updated_at = excluded.updated_at`, value.projectId,
      JSON.stringify(value),
      new Date().toISOString());

  return value;
}
