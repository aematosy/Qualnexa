import {
  mkdtempSync,
  rmSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  closeDatabase,
  openDatabase,
} from "../infrastructure/persistence/database.js";

/**
 * Opens a throwaway database for a test. `reopen()` closes and opens the
 * same file again, simulating a backend restart.
 */
export function useTempDatabase(): {
  path: string;
  reopen: () => void;
  dispose: () => void;
} {

  const directory =
    mkdtempSync(
      join(tmpdir(), "qualnexa-test-"),
    );

  const path =
    join(directory, "qualnexa.db");

  openDatabase(path);

  return {
    path,

    reopen: () => {
      openDatabase(path);
    },

    dispose: () => {
      closeDatabase();
      rmSync(
        directory,
        {
          recursive: true,
          force: true,
        },
      );
    },
  };
}
