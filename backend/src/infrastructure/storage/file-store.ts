import type { Readable } from "node:stream";

/** A file on disk, or its whole content. */
export type FileSource = { path: string } | { content: Buffer };

export interface StoredFile {
  stream: Readable;
  sizeBytes: number | undefined;
}

/**
 * Where finished files live. Keys are relative paths separated by `/` on every
 * operating system, such as `artifacts/<execution>/report.zip`.
 */
export interface FileStore {
  put(key: string, source: FileSource): Promise<void>;
  /** Undefined when the file does not exist. */
  open(key: string): Promise<StoredFile | undefined>;
  /** Keys under a prefix ending in `/`. */
  list(prefix: string): Promise<string[]>;
  /** Removes a file, or everything under a prefix ending in `/`. Removing nothing is not an error. */
  remove(keyOrPrefix: string): Promise<void>;
}

/** The storage does not answer or refuses. `statusCode` makes the API reply 503. */
export class StorageUnavailableError extends Error {
  readonly statusCode = 503;
  readonly code = "storage_unavailable";

  /** `reason` never contains credentials: it is a network code or the code sent by the service. */
  constructor(readonly reason: string, cause?: unknown) {
    super("The file storage is not available right now. Try again in a moment.", { cause });
  }
}

/** The service answered that this configuration is wrong: trying again does not help. */
export class StorageRejectedError extends StorageUnavailableError {}

export function segmentsOf(key: string): string[] {
  const segments = key.replace(/\/$/, "").split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === ".." || segment.includes("\0"))) {
    throw new Error("Invalid file key.");
  }
  return segments;
}
