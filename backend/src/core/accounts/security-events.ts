import { randomUUID } from "node:crypto";

import { all, run } from "../../infrastructure/persistence/database.js";
import type { WorkspaceId } from "../workspaces/workspace.js";

const KEEP_DAYS = 90;
const PAGE = 50;

export type SecurityEventKind =
  | "SIGN_IN" | "SIGN_IN_FAILED" | "ACCOUNT_CREATED" | "INVITATION_SENT" | "INVITATION_CANCELLED"
  | "PROVIDER_CONNECTED" | "PROVIDER_DISCONNECTED" | "PASSWORD_CHANGED" | "MEMBER_CHANGED"
  | "COMPUTER_CONNECTED" | "COMPUTER_DISCONNECTED" | "KEY_CREATED" | "KEY_REVOKED"
  | "SETTINGS_CHANGED" | "LIMIT_REACHED"
  | "APP_CONNECTED" | "APP_REFUSED" | "APP_DISCONNECTED" | "APP_ACCESS_CHANGED" | "APP_CALL";

/** What AI apps do, by MCP. */
const APP_KINDS: SecurityEventKind[] = ["APP_CONNECTED", "APP_REFUSED", "APP_DISCONNECTED", "APP_ACCESS_CHANGED", "APP_CALL"];

export const OUTCOMES = ["ALLOWED", "DENIED", "LIMITED", "FAILED"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** An operation of an AI app: what it was, never what it asked nor what it was answered. */
export interface AppOperation {
  client: string;
  operation: string;
  /** `run:<id>`, `project:<id>` or `test:<id>`. */
  target?: string | undefined;
  scope?: string | undefined;
  outcome: Outcome;
  protocol?: string | undefined;
  latencyMs?: number | undefined;
  requestId?: string | undefined;
}

/** What the owner of the installation also knows of the other spaces: who came in and what was refused, never their work. */
const FOR_THE_OWNER: SecurityEventKind[] = ["ACCOUNT_CREATED", "SIGN_IN_FAILED", "LIMIT_REACHED"];

export interface NewSecurityEvent {
  kind: SecurityEventKind;
  /** Unknown when someone fails to enter an account that does not exist. */
  workspace?: WorkspaceId | undefined;
  userId?: string | undefined;
  /** The method, the reason or the name of what changed. Never an email typed by a stranger, a token or a value. */
  detail?: string | undefined;
  app?: AppOperation | undefined;
}

export interface SecurityEvent {
  id: string;
  at: string;
  kind: SecurityEventKind;
  person?: string | undefined;
  detail?: string | undefined;
  /** Of the space of whoever asks. */
  own: boolean;
  app?: AppOperation | undefined;
}

export async function recordSecurityEvent(event: NewSecurityEvent, now = new Date()): Promise<void> {
  const { app } = event;
  await run(`
    INSERT INTO security_events (id, created_at, kind, workspace_id, user_id, detail, client, operation, target, scope, outcome, protocol, latency_ms, request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, randomUUID(), now.toISOString(), event.kind, event.workspace ?? null, event.userId ?? null, event.detail?.slice(0, 300) ?? null,
  app?.client ?? null, app?.operation ?? null, app?.target ?? null, app?.scope ?? null, app?.outcome ?? null, app?.protocol ?? null, app?.latencyMs ?? null, app?.requestId ?? null);
}

export interface EventFilter { source?: "apps" | "accounts" | undefined; client?: string | undefined; operation?: string | undefined; outcome?: Outcome | undefined }

/** The latest first. `before` is the `next` of the earlier page. */
export async function listSecurityEvents(scope: { workspace: WorkspaceId; owner: boolean }, before?: string, filter: EventFilter = {}): Promise<{ events: SecurityEvent[]; next?: string | undefined }> {
  const [at = "9999", id = ""] = before?.split("~") ?? [];
  const apps = `e.kind IN (${APP_KINDS.map((kind) => `'${kind}'`).join(", ")})`;
  const wanted: [string, string][] = [];
  for (const column of ["client", "operation", "outcome"] as const) {
    const value = filter[column];
    if (value) wanted.push([`e.${column} = ?`, value]);
  }
  const rows = await all<{
    id: string; created_at: string; kind: SecurityEventKind; email: string | null; detail: string | null; workspace_id: string | null;
    client: string | null; operation: string | null; target: string | null; scope: string | null; outcome: Outcome | null; protocol: string | null; latency_ms: number | null; request_id: string | null;
  }>(`
    SELECT e.*, u.email
    FROM security_events e LEFT JOIN users u ON u.id = e.user_id
    WHERE (e.workspace_id = ? OR (? = 'owner' AND e.kind IN (${FOR_THE_OWNER.map(() => "?").join(", ")})))
      ${filter.source ? `AND ${filter.source === "apps" ? "" : "NOT "}${apps}` : ""}
      ${wanted.map(([condition]) => `AND ${condition}`).join(" ")}
      AND (e.created_at < ? OR (e.created_at = ? AND e.id < ?))
    ORDER BY e.created_at DESC, e.id DESC LIMIT ${PAGE + 1}
  `, scope.workspace, scope.owner ? "owner" : "", ...FOR_THE_OWNER, ...wanted.map(([, value]) => value), at, at, id);

  const page = rows.slice(0, PAGE);
  const last = page.at(-1);
  return {
    events: page.map((row) => ({
      id: row.id, at: row.created_at, kind: row.kind, own: row.workspace_id === scope.workspace,
      ...(row.email ? { person: row.email } : {}), ...(row.detail ? { detail: row.detail } : {}),
      ...(row.client && row.operation && row.outcome ? { app: {
        client: row.client, operation: row.operation, outcome: row.outcome,
        ...(row.target ? { target: row.target } : {}), ...(row.scope ? { scope: row.scope } : {}), ...(row.protocol ? { protocol: row.protocol } : {}),
        ...(row.latency_ms === null ? {} : { latencyMs: row.latency_ms }), ...(row.request_id ? { requestId: row.request_id } : {}),
      } } : {}),
    })),
    ...(rows.length > PAGE && last ? { next: `${last.created_at}~${last.id}` } : {}),
  };
}

/** The apps and operations that there are to choose from. */
export async function appFacets(workspace: WorkspaceId): Promise<{ clients: string[]; operations: string[] }> {
  const values = async (column: "client" | "operation") =>
    (await all<{ value: string }>(`SELECT DISTINCT ${column} AS value FROM security_events WHERE workspace_id = ? AND ${column} IS NOT NULL ORDER BY 1 LIMIT 100`, workspace)).map((row) => row.value);
  return { clients: await values("client"), operations: await values("operation") };
}

export async function forgetOldSecurityEvents(now: Date): Promise<void> {
  await run("DELETE FROM security_events WHERE created_at < ?", new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString());
}
