import type {
  ProjectManifest,
} from "../types/api-project";

/** What changed in a project's test catalog after a re-scan (from the backend). */
export interface RescanSummary {
  testsBefore: number;
  testsAfter: number;
  added: number;
  removed: number;
}

export interface RescanResponse {
  project: ProjectManifest;
  summary: RescanSummary;
}

export type RescanAvailability = "AVAILABLE" | "REUPLOAD" | "HIDDEN";

/** Local folders (and repositories) can be re-scanned; uploads are copies; CI-only projects have no code; a connected computer reads its own. */
export function rescanAvailability(sourceType: string): RescanAvailability {
  if (sourceType === "CI" || sourceType === "RUNNER") return "HIDDEN";
  if (sourceType === "LOCAL_UPLOAD") return "REUPLOAD";
  return "AVAILABLE";
}

/** `42 → 45 tests · +4 · −1`, or `42 tests · no changes`. */
export function formatRescanSummary(summary: RescanSummary, testWord = "test"): string {
  const plural = (count: number) => `${testWord}${count === 1 ? "" : "s"}`;

  if (summary.added === 0 && summary.removed === 0 && summary.testsBefore === summary.testsAfter) {
    return `${summary.testsAfter} ${plural(summary.testsAfter)} · no changes`;
  }

  return `${summary.testsBefore} → ${summary.testsAfter} ${plural(summary.testsAfter)} · +${summary.added} · −${summary.removed}`;
}

export async function rescanProject(projectId: string): Promise<RescanResponse> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/rescan`, { method: "POST" });
  const body = (await response.json().catch(() => ({}))) as Partial<RescanResponse> & { message?: string };

  if (!response.ok || !body.project || !body.summary) {
    throw new Error(body.message ?? `Re-scan failed (HTTP ${response.status}).`);
  }

  return { project: body.project, summary: body.summary };
}
