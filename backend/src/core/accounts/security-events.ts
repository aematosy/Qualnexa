import { randomUUID } from "node:crypto";

import { all, run } from "../../infrastructure/persistence/database.js";
import type { WorkspaceId } from "../workspaces/workspace.js";

const KEEP_DAYS = 90;
const PAGE = 50;

export type SecurityEventKind =
  | "SIGN_IN" | "SIGN_IN_FAILED" | "ACCOUNT_CREATED" | "INVITATION_SENT" | "INVITATION_CANCELLED"
  | "PROVIDER_CONNECTED" | "PROVIDER_DISCONNECTED" | "PASSWORD_CHANGED" | "MEMBER_CHANGED"
  | "COMPUTER_CONNECTED" | "COMPUTER_DISCONNECTED" | "KEY_CREATED" | "KEY_REVOKED"
  | "SETTINGS_CHANGED" | "LIMIT_REACHED";

/** What the owner of the installation also knows of the other spaces: who came in and what was refused, never their work. */
const FOR_THE_OWNER: SecurityEventKind[] = ["ACCOUNT_CREATED", "SIGN_IN_FAILED", "LIMIT_REACHED"];

export interface NewSecurityEvent {
  kind: SecurityEventKind;
  /** Unknown when someone fails to enter an account that does not exist. */
  workspace?: WorkspaceId | undefined;
  userId?: string | undefined;
  /** The method, the reason or the name of what changed. Never an email typed by a stranger, a token or a value. */
  detail?: string | undefined;
}

export interface SecurityEvent {
  id: string;
  at: string;
  kind: SecurityEventKind;
  person?: string | undefined;
  detail?: string | undefined;
  /** Of the space of whoever asks. */
  own: boolean;
}

export async function recordSecurityEvent(event: NewSecurityEvent, now = new Date()): Promise<void> {
  await run("INSERT INTO security_events (id, created_at, kind, workspace_id, user_id, detail) VALUES (?, ?, ?, ?, ?, ?)",
    randomUUID(), now.toISOString(), event.kind, event.workspace ?? null, event.userId ?? null, event.detail?.slice(0, 300) ?? null);
}

/** The latest first. `before` is the `next` of the earlier page. */
export async function listSecurityEvents(scope: { workspace: WorkspaceId; owner: boolean }, before?: string): Promise<{ events: SecurityEvent[]; next?: string | undefined }> {
  const [at = "9999", id = ""] = before?.split("~") ?? [];
  const rows = await all<{ id: string; created_at: string; kind: SecurityEventKind; email: string | null; detail: string | null; workspace_id: string | null }>(`
    SELECT e.id, e.created_at, e.kind, e.detail, e.workspace_id, u.email
    FROM security_events e LEFT JOIN users u ON u.id = e.user_id
    WHERE (e.workspace_id = ? OR (? = 'owner' AND e.kind IN (${FOR_THE_OWNER.map(() => "?").join(", ")})))
      AND (e.created_at < ? OR (e.created_at = ? AND e.id < ?))
    ORDER BY e.created_at DESC, e.id DESC LIMIT ${PAGE + 1}
  `, scope.workspace, scope.owner ? "owner" : "", ...FOR_THE_OWNER, at, at, id);

  const page = rows.slice(0, PAGE);
  const last = page.at(-1);
  return {
    events: page.map((row) => ({
      id: row.id, at: row.created_at, kind: row.kind, own: row.workspace_id === scope.workspace,
      ...(row.email ? { person: row.email } : {}), ...(row.detail ? { detail: row.detail } : {}),
    })),
    ...(rows.length > PAGE && last ? { next: `${last.created_at}~${last.id}` } : {}),
  };
}

export async function forgetOldSecurityEvents(now: Date): Promise<void> {
  await run("DELETE FROM security_events WHERE created_at < ?", new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString());
}
