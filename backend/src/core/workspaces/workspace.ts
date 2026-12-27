import { randomUUID } from "node:crypto";

/**
 * Whose data it is. Every account belongs to one space and sees nothing of
 * the others. Its own type, so that forgetting it, or giving the id of
 * something else, does not compile.
 */
export type WorkspaceId = string & { readonly __workspace: true };

/** The one of the first account, and of everything that was there before there were spaces. */
export const INITIAL_WORKSPACE = "initial" as WorkspaceId;

export function newWorkspace(): WorkspaceId {
  return randomUUID() as WorkspaceId;
}
