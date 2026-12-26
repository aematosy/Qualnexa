import {
  randomUUID,
} from "node:crypto";

import type {
  ProjectManifest,
} from "./model.js";

import {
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
export function registerCiProject(name: string): Promise<ProjectManifest> {
  const slug = ciSlug(name);

  if (!slug) {
    throw new Error("The project name needs letters or digits.");
  }

  return saveProject({
    id: randomUUID(),
    name: name.trim(),
    source: { type: "CI", location: `ci://${slug}` },
    runtimes: [],
    buildTools: [],
    frameworks: [],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
    environments: [],
    executionProfiles: [],
    inspectionStatus: "INSPECTED",
  });
}
