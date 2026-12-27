import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

import { findFiles } from "../core/inspection/file-finder.js";
import { fileExists, readTextIfExists } from "../core/inspection/file-utils.js";

const FILES = /^(requirements[\w.-]*\.txt|(dev|test)[-_]requirements\.txt|setup\.(py|cfg)|pytest\.ini|tox\.ini|conftest\.py|Pipfile|.*\.robot|test_.*\.py|.*_test\.py)$/;

const filesOf = async (folder: string) => (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isFile()).map((entry) => entry.name);

/** Files that say it is Python when there is no pyproject.toml. */
export async function isPythonProject(root: string): Promise<boolean> {
  const names = [await filesOf(root), await filesOf(resolve(root, "tests")), await filesOf(resolve(root, "test"))].flat();
  if (names.some((name) => FILES.test(name)) || await fileExists(resolve(root, "features", "steps", "__init__.py"))) return true;
  if ((await filesOf(resolve(root, "features", "steps"))).some((name) => name.endsWith(".py"))) return true;
  // Its suites may be in any folder.
  return !await fileExists(resolve(root, "package.json")) && !await fileExists(resolve(root, "pom.xml")) && (await findFiles(root, (_path, name) => name.endsWith(".robot"))).length > 0;
}

/** It says that it uses Pytest, or has what only Pytest reads. */
export async function usesPytest(root: string): Promise<boolean> {
  const names = await filesOf(root);
  if (names.some((name) => name === "pytest.ini" || name === "conftest.py")) return true;
  const definitions = names.filter((name) => /^(pyproject\.toml|setup\.(py|cfg)|tox\.ini|Pipfile|requirements[\w.-]*\.txt|(dev|test)[-_]requirements\.txt)$/.test(name));
  for (const name of definitions) if (/pytest/i.test(await readTextIfExists(resolve(root, name)) ?? "")) return true;
  if (!await isPythonProject(root)) return false;
  // Pytest also runs the ones written with unittest.
  const tests = await findFiles(root, (_path, name) => /^(test_.*|.*_test)\.py$/.test(name));
  return tests.length > 0 && !await fileExists(resolve(root, "features", "steps"));
}
