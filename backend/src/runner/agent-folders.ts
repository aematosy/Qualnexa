import { randomUUID } from "node:crypto";

import { checkFolder, FolderError, isInside } from "./authorized-folder.js";
import { readConfig } from "./config.js";
import type { Inspector } from "./find-projects.js";
import type { PickFolder } from "./share-folder.js";

/**
 * The folders of a computer with Qualnexa Agent. Each one was chosen by a
 * person in the window of the system, that the Agent opens. Only those are
 * read, and each time it is checked that nothing in them leads outside.
 */
export class AgentFolders implements Inspector {
  private waiting: { id: string; answer: (chosen: { path?: string | undefined; problem?: string | undefined }) => void } | undefined;
  /** The one that is being added: not in the settings yet. */
  private adding: string | undefined;

  constructor(
    private readonly inner: Inspector,
    private readonly allowOnly: (...roots: string[]) => void,
    private readonly ask: (id: string) => void,
  ) {}

  readonly pick: PickFolder = async (signal) => {
    const id = randomUUID();
    const { path, problem } = await new Promise<{ path?: string | undefined; problem?: string | undefined }>((answer) => {
      this.waiting = { id, answer };
      signal.addEventListener("abort", () => answer({}), { once: true });
      this.ask(id);
    });
    if (problem) throw new Error(problem);
    if (path) {
      await checkFolder(path, path);
      this.adding = path;
    }
    return path;
  };

  chosen({ id, ...chosen }: { id: string; path?: string | undefined; problem?: string | undefined }): void {
    if (this.waiting?.id !== id) return;
    const { answer } = this.waiting;
    this.waiting = undefined;
    answer(chosen);
  }

  inspect: Inspector["inspect"] = async (name, source) => {
    const { folders, roots } = readConfig();
    const authorised = [...folders.map(({ path }) => path), ...roots, ...this.adding ? [this.adding] : []];
    const root = authorised.find((path) => isInside(path, source.location));
    if (!root) throw new FolderError("FOLDER_NOT_ALLOWED", "The folder is not one of those that were chosen.");
    await checkFolder(root, source.location);
    this.allowOnly(...authorised);
    return this.inner.inspect(name, source);
  };
}
