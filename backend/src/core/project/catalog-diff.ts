import type {
  TestCatalog,
} from "./model.js";

export interface CatalogDiff {
  testsBefore: number;
  testsAfter: number;
  added: number;
  removed: number;
}

function testIds(
  catalog: TestCatalog,
): Set<string> {

  return new Set(
    catalog.containers.flatMap(
      (container) =>
        container.tests.map(
          (item) => item.id,
        ),
    ),
  );
}

/**
 * Compares two test catalogs by test id: how many tests each one has, and
 * how many ids appear only in the new one (added) or only in the old one
 * (removed).
 */
export function diffCatalogs(
  before: TestCatalog,
  after: TestCatalog,
): CatalogDiff {

  const previous =
    testIds(before);

  const next =
    testIds(after);

  return {
    testsBefore:
      previous.size,

    testsAfter:
      next.size,

    added:
      [...next].filter(
        (id) => !previous.has(id),
      ).length,

    removed:
      [...previous].filter(
        (id) => !next.has(id),
      ).length,
  };
}
