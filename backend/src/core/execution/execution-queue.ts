import { AsyncResource } from "node:async_hooks";
import {
  resolve,
  sep,
} from "node:path";

interface QueuedExecution {
  id: string;

  /** Folders the execution writes to. */
  folders: string[];

  run: () => Promise<void>;
}

function sameOrInside(
  folder: string,
  parent: string,
): boolean {
  return folder === parent ||
    folder.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

function shareFolder(
  left: QueuedExecution,
  right: QueuedExecution,
): boolean {
  return left.folders.some((a) =>
    right.folders.some((b) =>
      sameOrInside(a, b) || sameOrInside(b, a)));
}

/**
 * Starts executions in order, up to `limit()` at once and never two that
 * share a folder: they would overwrite and collect each other's reports.
 */
export class ExecutionQueue {

  private waiting: QueuedExecution[] = [];

  private readonly active =
    new Map<string, QueuedExecution>();

  constructor(
    private readonly limit: () => number,
  ) {}

  /** Returns whether it started right away. */
  add(
    id: string,
    folders: string[],
    run: () => Promise<void>,
  ): boolean {
    this.waiting.push({
      id,
      folders: folders.map((folder) => resolve(folder)),
      // In the context of who asked for it, not of the execution that ends before it.
      run: AsyncResource.bind(run),
    });

    this.startNext();

    return this.active.has(id);
  }

  /** Takes an execution that has not started out of the queue. */
  remove(id: string): boolean {
    const before = this.waiting.length;

    this.waiting =
      this.waiting.filter((item) => item.id !== id);

    if (this.waiting.length === before) {
      return false;
    }

    // It may have been holding back others that share its folder.
    this.startNext();
    return true;
  }

  isActive(id: string): boolean {
    return this.active.has(id);
  }

  private startNext(): void {
    const held: QueuedExecution[] = [];

    for (const item of this.waiting) {
      // Later executions of a folder do not overtake the ones held here.
      const blocked =
        this.active.size >= this.limit() ||
        [...this.active.values(), ...held].some((other) => shareFolder(item, other));

      if (blocked) {
        held.push(item);
      } else {
        this.active.set(item.id, item);
        void this.execute(item);
      }
    }

    this.waiting = held;
  }

  private async execute(
    item: QueuedExecution,
  ): Promise<void> {
    try {
      await item.run();
    } catch (error) {
      // An execution reports its own failures; this one could not even do that.
      console.error(`Execution ${item.id} ended unexpectedly:`, error);
    } finally {
      this.active.delete(item.id);
      this.startNext();
    }
  }
}
