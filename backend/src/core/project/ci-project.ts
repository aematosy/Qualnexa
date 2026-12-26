import {
  randomUUID,
} from "node:crypto";

import type {
  ProjectManifest,
} from "./model.js";

import {
  listProjects,
  saveProject,
} from "./project-store.js";

/** `Checkout Web` -> `checkout-web`. */
export function ciSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Registers (or returns) a CI-only project: no local code, no catalog; its
 * executions arrive from pipelines. Identity is `ci://<slug>`, so the same
 * name always maps to the same project.
 */
export async function registerCiProject(name: string): Promise<ProjectManifest> {
  const slug = ciSlug(name);

  if (!slug) {
    throw new Error("The project name needs letters or digits.");
  }

  const location = `ci://${slug}`;
  // The same name again: it keeps what was configured since.
  const existing = (await listProjects()).find((project) => project.source.location === location);
  if (existing) return existing;

  return saveProject({
    id: randomUUID(),
    name: name.trim(),
    source: { type: "CI", location },
    runtimes: [],
    buildTools: [],
    frameworks: [],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
    environments: [],
    executionProfiles: [],
    inspectionStatus: "INSPECTED",
  });
}
