import type { ProjectManifest } from "../types/api-project";
import type { ComputerTools } from "../types/computer";

export const LANGUAGES: Record<string, string> = { JAVA: "Java", PYTHON: "Python", NODE: "Node.js" };

/** What is chosen of a version: Java "17", Node.js "22", Python "3.12". */
export function shortVersion(type: string, version: string): string {
  const [major = "", minor = ""] = version.split(".");
  if (type === "PYTHON") return `${major}.${minor}`;
  return type === "JAVA" && major === "1" ? minor : major;
}

export interface VersionChoice { value: string; label: string }

/** What a run can use of a language: what the computer has, and what can be got for it. */
export function versionChoices(type: string, tools: ComputerTools): { installed: VersionChoice[]; others: VersionChoice[] } {
  const installed = new Map<string, VersionChoice>();
  const sorted = tools.runtimes.filter((item) => item.type === type).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.version.localeCompare(a.version, undefined, { numeric: true }));
  for (const { version, isDefault, origin } of sorted) {
    const value = shortVersion(type, version);
    if (!installed.has(value)) installed.set(value, { value, label: `${version}${isDefault ? " (default)" : origin === "QUALNEXA" ? " (kept by Qualnexa)" : ""}` });
  }
  const others = (tools.downloadable[type] ?? []).filter((value) => !installed.has(value)).map((value) => ({ value, label: value }));
  return { installed: [...installed.values()], others };
}

/** The connected computer that has the code of a project. */
export const computerOf = (project: ProjectManifest): string | undefined => /^runner:([^/]+)\//.exec(project.source.location)?.[1];
