import { resolve } from "node:path";

import { fileExists } from "../core/inspection/file-utils.js";

const FILES = ["requirements.txt", "requirements-dev.txt", "requirements-test.txt", "setup.py", "pytest.ini", "tox.ini", "conftest.py"];

/** Files that say it is Python when there is no pyproject.toml. */
export async function isPythonProject(root: string): Promise<boolean> {
  return (await Promise.all(FILES.map((name) => fileExists(resolve(root, name))))).some(Boolean);
}
