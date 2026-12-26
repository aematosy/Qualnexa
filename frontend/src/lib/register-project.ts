import type { ProjectManifest } from "../types/api-project";
import type { AddProjectRequest } from "../types/project";
import { api } from "./session";

async function send(url: string, body: FormData | object): Promise<ProjectManifest> {
  const form = body instanceof FormData;
  const response = await fetch(url, {
    method: "POST",
    ...(form ? {} : { headers: { "Content-Type": "application/json" } }),
    body: form ? body : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as ProjectManifest & { message?: string };
  if (!response.ok) throw new Error(payload.message ?? "The project could not be analyzed.");
  return payload;
}

function upload(name: string, mode: "FOLDER" | "ZIP", files: File[]): Promise<ProjectManifest> {
  const form = new FormData();
  form.append("name", name);
  form.append("mode", mode);

  if (mode === "ZIP") {
    form.append("archive", files[0] as File);
  } else {
    form.append("relativePaths", JSON.stringify(files.map((file) => file.webkitRelativePath || file.name)));
    for (const file of files) form.append("files", file);
  }

  return send("/api/projects/upload", form);
}

/** Registers a project from any supported source; throws with a readable message. */
export async function registerProject(request: AddProjectRequest): Promise<ProjectManifest> {
  if (request.sourceType === "CI") {
    const project = await send("/api/projects/ci", { name: request.name });
    if (!request.github) return project;
    return api<ProjectManifest>(`/api/projects/${encodeURIComponent(project.id)}/github`, { method: "PUT", body: JSON.stringify(request.github) });
  }
  if (request.sourceType !== "LOCAL") throw new Error("Cloning from GitHub or Bitbucket is not available yet. Use a local project.");

  if (request.localMode === "PATH" && request.localPath) {
    return send("/api/projects/inspect", { name: request.name, sourceType: "LOCAL_PATH", location: request.localPath });
  }
  if (request.localMode === "ZIP" && request.localArchive) return upload(request.name, "ZIP", [request.localArchive]);
  if (request.localMode === "FOLDER" && request.localFiles?.length) return upload(request.name, "FOLDER", request.localFiles);

  throw new Error("Choose the folder, ZIP file or path of the project.");
}
