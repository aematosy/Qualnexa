import {
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";

import {
  all,
  isUniqueViolation,
  one,
  run,
  transaction,
} from "../../infrastructure/persistence/database.js";

import {
  INITIAL_WORKSPACE,
  type WorkspaceId,
} from "../workspaces/workspace.js";

/** Inside its space. */
export type Role = "ADMIN" | "MEMBER";
export type AccountStatus = "ACTIVE" | "DISABLED";
export type IdentityProvider = "google" | "github";
export type TokenKind = "VERIFY" | "INVITE" | "RESET";

/** A user as the rest of the system sees it (no password hash). */
export interface Account {
  id: string;
  email: string;
  name: string;
  workspace: WorkspaceId;
  /** Looks after the installation: email, sign-in, access and storage. It does not see the data of others. */
  owner: boolean;
  role: Role;
  status: AccountStatus;
  verified: boolean;
  hasPassword: boolean;
  providers: IdentityProvider[];
  createdAt: string;
  lastLoginAt?: string | undefined;
}

interface UserRow {
  id: string;
  workspace_id: WorkspaceId;
  instance_admin: number;
  email: string;
  name: string;
  password_hash: string | null;
  role: Role;
  status: AccountStatus;
  email_verified_at: string | null;
  created_at: string;
  last_login_at: string | null;
  providers: IdentityProvider[];
}

export interface OneTimeToken {
  id: string;
  kind: TokenKind;
  email: string;
  userId?: string | undefined;
  role?: Role | undefined;
  invitedBy?: string | undefined;
  /** Of an invitation: the space of whoever invites, and whether it is to share it or to have another. */
  workspace?: WorkspaceId | undefined;
  shares: boolean;
  createdAt: string;
  expiresAt: string;
  usedAt?: string | undefined;
  cancelledAt?: string | undefined;
}

interface TokenRow {
  id: string;
  token_hash: string;
  kind: TokenKind;
  email: string;
  user_id: string | null;
  role: Role | null;
  invited_by: string | null;
  workspace_id: WorkspaceId | null;
  shares: number;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  cancelled_at: string | null;
}

export class AccountError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** sha256 hex: how sessions and one-time tokens are stored. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Runs `work` in a transaction; two of them never overlap (first administrator, last administrator…). */
export function inTransaction<T>(work: () => Promise<T>): Promise<T> {
  return transaction(work, "accounts");
}

/** Users with the providers they can sign in with. */
const SELECT_USER = `
  SELECT u.*, ARRAY(SELECT i.provider FROM user_identities i WHERE i.user_id = u.id ORDER BY i.provider) AS providers
  FROM users u
`;

function toAccount(row: UserRow): Account {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    workspace: row.workspace_id,
    owner: row.instance_admin === 1,
    role: row.role,
    status: row.status,
    verified: Boolean(row.email_verified_at),
    hasPassword: Boolean(row.password_hash),
    providers: row.providers,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? undefined,
  };
}

// ---------------------------------------------------------------- users

export async function countUsers(): Promise<number> {
  return (await one<{ total: number }>("SELECT COUNT(*)::int AS total FROM users"))?.total ?? 0;
}

export async function getAccount(id: string): Promise<Account | undefined> {
  const row = await one<UserRow>(`${SELECT_USER} WHERE u.id = ?`, id);
  return row ? toAccount(row) : undefined;
}

export async function findAccountByEmail(email: string): Promise<Account | undefined> {
  const row = await one<UserRow>(`${SELECT_USER} WHERE u.email = ?`, normaliseEmail(email));
  return row ? toAccount(row) : undefined;
}

export async function passwordHashOf(userId: string): Promise<string | undefined> {
  const row = await one("SELECT password_hash FROM users WHERE id = ?", userId) as { password_hash: string | null } | undefined;
  return row?.password_hash ?? undefined;
}

export async function listAccounts(workspace: WorkspaceId): Promise<Account[]> {
  return (await all<UserRow>(`${SELECT_USER} WHERE u.workspace_id = ? ORDER BY u.created_at`, workspace)).map(toAccount);
}

export async function createAccount(input: {
  email: string;
  name: string;
  workspace: WorkspaceId;
  role: Role;
  owner?: boolean | undefined;
  passwordHash?: string | undefined;
  verified: boolean;
}, now = new Date()): Promise<Account> {
  const id = randomUUID();
  const at = now.toISOString();

  try {
    await run(`
      INSERT INTO users (id, email, name, password_hash, role, status, email_verified_at, created_at, workspace_id, instance_admin)
      VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)
    `, id, normaliseEmail(input.email), input.name.trim(), input.passwordHash ?? null, input.role, input.verified ? at : null, at, input.workspace, input.owner ? 1 : 0);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AccountError(409, "exists", "An account with this email already exists.");
    throw error;
  }

  return await getAccount(id) as Account;
}

export async function updateProfile(userId: string, changes: { name?: string; passwordHash?: string | null; verified?: boolean }, now = new Date()): Promise<Account> {
  if (changes.name !== undefined) await run("UPDATE users SET name = ? WHERE id = ?", changes.name.trim(), userId);
  if (changes.passwordHash !== undefined) await run("UPDATE users SET password_hash = ? WHERE id = ?", changes.passwordHash, userId);
  if (changes.verified) await run("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?", now.toISOString(), userId);
  const account = await getAccount(userId);
  if (!account) throw new AccountError(404, "not_found", "Account not found.");
  return account;
}

export async function recordLogin(userId: string, now = new Date()): Promise<void> {
  await run("UPDATE users SET last_login_at = ? WHERE id = ?", now.toISOString(), userId);
}

async function otherActiveAdmins(account: Account): Promise<number> {
  return (await one<{ total: number }>("SELECT COUNT(*)::int AS total FROM users WHERE workspace_id = ? AND role = 'ADMIN' AND status = 'ACTIVE' AND id <> ?", account.workspace, account.id))?.total ?? 0;
}

async function otherActiveOwners(account: Account): Promise<number> {
  return (await one<{ total: number }>("SELECT COUNT(*)::int AS total FROM users WHERE instance_admin = 1 AND status = 'ACTIVE' AND id <> ?", account.id))?.total ?? 0;
}

/**
 * An installation from before there were owners: the administrators that its
 * configuration names or, without them, the first one. Does nothing when it
 * already has one.
 */
export function ensureOwner(adminEmails: string[]): Promise<void> {
  return inTransaction(async () => {
    if (await one("SELECT 1 FROM users WHERE instance_admin = 1 LIMIT 1")) return;
    const admins = (await listAccounts(INITIAL_WORKSPACE)).filter((account) => account.role === "ADMIN" && account.status === "ACTIVE");
    const named = admins.filter((account) => adminEmails.includes(account.email));
    for (const { id } of named.length > 0 ? named : admins.slice(0, 1)) await run("UPDATE users SET instance_admin = 1 WHERE id = ?", id);
  });
}

/** Changes role and/or status; never leaves the space without an active ADMIN, nor the installation without its owner. */
export function updateMembership(workspace: WorkspaceId, userId: string, changes: { role?: Role; status?: AccountStatus }): Promise<Account> {
  return inTransaction(async () => {
    const current = await getAccount(userId);
    if (current?.workspace !== workspace) throw new AccountError(404, "not_found", "User not found.");

    const losesAdmin = current.role === "ADMIN" && current.status === "ACTIVE"
      && ((changes.role !== undefined && changes.role !== "ADMIN") || changes.status === "DISABLED");

    if (losesAdmin && await otherActiveAdmins(current) === 0) {
      throw new AccountError(409, "last_admin", "At least one active administrator must remain.");
    }
    if (losesAdmin && current.owner && await otherActiveOwners(current) === 0) {
      throw new AccountError(409, "last_owner", "This account looks after the installation: it must stay as an active administrator.");
    }

    if (changes.role) await run("UPDATE users SET role = ? WHERE id = ?", changes.role, userId);
    if (changes.status) await run("UPDATE users SET status = ? WHERE id = ?", changes.status, userId);
    if (changes.status === "DISABLED") await revokeUserSessions(userId);

    return await getAccount(userId) as Account;
  });
}

// ---------------------------------------------------------------- identities

export async function findAccountByIdentity(provider: IdentityProvider, subject: string): Promise<Account | undefined> {
  const row = await one("SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?", provider, subject) as { user_id: string } | undefined;
  return row ? await getAccount(row.user_id) : undefined;
}

export async function linkIdentity(userId: string, provider: IdentityProvider, subject: string, email: string, now = new Date()): Promise<void> {
  await run(`
    INSERT INTO user_identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(provider, subject) DO NOTHING
  `, provider, subject, userId, normaliseEmail(email), now.toISOString());
}

export async function unlinkIdentities(userId: string, provider: IdentityProvider): Promise<void> {
  await run("DELETE FROM user_identities WHERE user_id = ? AND provider = ?", userId, provider);
}

// ---------------------------------------------------------------- sessions

export async function createSession(userId: string, days: number, userAgent?: string, now = new Date()): Promise<string> {
  const token = newToken();
  const at = now.toISOString();
  await run("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)", hashToken(token), userId, at, at, new Date(now.getTime() + days * 86_400_000).toISOString(), userAgent?.slice(0, 200) ?? null);
  return token;
}

/**
 * The active, verified account behind a session token, or undefined.
 * Expiry slides: each use (at most once a minute) pushes it `days` ahead.
 */
export async function resolveSession(token: string | undefined, days: number, now = new Date()): Promise<Account | undefined> {
  if (!token) return undefined;
  const hash = hashToken(token);
  const row = await one("SELECT user_id, last_seen_at, expires_at FROM sessions WHERE token_hash = ?", hash) as { user_id: string; last_seen_at: string; expires_at: string } | undefined;

  if (!row) return undefined;

  if (Date.parse(row.expires_at) <= now.getTime()) {
    await run("DELETE FROM sessions WHERE token_hash = ?", hash);
    return undefined;
  }

  const account = await getAccount(row.user_id);
  if (!account || account.status !== "ACTIVE" || !account.verified) return undefined;

  if (now.getTime() - Date.parse(row.last_seen_at) > 60_000) {
    await run("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?", now.toISOString(), new Date(now.getTime() + days * 86_400_000).toISOString(), hash);
  }

  return account;
}

export async function revokeSession(token: string): Promise<void> {
  await run("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));
}

/** Closes every session of a user, except `keepToken` when given. */
export async function revokeUserSessions(userId: string, keepToken?: string): Promise<number> {
  const result = keepToken
    ? await run("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userId, hashToken(keepToken))
    : await run("DELETE FROM sessions WHERE user_id = ?", userId);
  return result;
}

export async function countUserSessions(userId: string): Promise<number> {
  return (await one<{ total: number }>("SELECT COUNT(*)::int AS total FROM sessions WHERE user_id = ?", userId))?.total ?? 0;
}

// ---------------------------------------------------------------- one-time tokens

function toToken(row: TokenRow): OneTimeToken {
  return {
    id: row.id,
    kind: row.kind,
    email: row.email,
    userId: row.user_id ?? undefined,
    role: row.role ?? undefined,
    invitedBy: row.invited_by ?? undefined,
    workspace: row.workspace_id ?? undefined,
    shares: row.shares === 1,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at ?? undefined,
    cancelledAt: row.cancelled_at ?? undefined,
  };
}

/** Issues a one-time token; pending tokens of the same kind and email (and space, when it is an invitation) are cancelled. */
export function issueToken(input: {
  kind: TokenKind;
  email: string;
  ttlMs: number;
  userId?: string | undefined;
  role?: Role | undefined;
  invitedBy?: string | undefined;
  workspace?: WorkspaceId | undefined;
  shares?: boolean | undefined;
}, now = new Date()): Promise<{ token: string; record: OneTimeToken }> {
  return inTransaction(async () => {
    const email = normaliseEmail(input.email);
    const at = now.toISOString();
    await run("UPDATE auth_tokens SET cancelled_at = ? WHERE kind = ? AND email = ? AND workspace_id IS NOT DISTINCT FROM ? AND used_at IS NULL AND cancelled_at IS NULL", at, input.kind, email, input.workspace ?? null);

    const token = newToken();
    const id = randomUUID();
    await run(`
      INSERT INTO auth_tokens (id, token_hash, kind, email, user_id, role, invited_by, created_at, expires_at, workspace_id, shares)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, id, hashToken(token), input.kind, email, input.userId ?? null, input.role ?? null, input.invitedBy ?? null, at, new Date(now.getTime() + input.ttlMs).toISOString(), input.workspace ?? null, input.shares ? 1 : 0);

    return { token, record: await getTokenRecord(id) as OneTimeToken };
  });
}

export async function getTokenRecord(id: string): Promise<OneTimeToken | undefined> {
  const row = await one("SELECT * FROM auth_tokens WHERE id = ?", id) as TokenRow | undefined;
  return row ? toToken(row) : undefined;
}

/** The pending, unexpired token of this kind, without using it. */
export async function peekToken(kind: TokenKind, token: string, now = new Date()): Promise<OneTimeToken | undefined> {
  const row = await one(`
    SELECT * FROM auth_tokens WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
  `, hashToken(token), kind, now.toISOString()) as TokenRow | undefined;
  return row ? toToken(row) : undefined;
}

/** Marks the token used if it is still pending; undefined when it was not (atomic). */
export async function consumeToken(kind: TokenKind, token: string, now = new Date()): Promise<OneTimeToken | undefined> {
  const hash = hashToken(token);
  const at = now.toISOString();
  const result = await run(`
    UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
  `, at, hash, kind, at);

  if (result !== 1) return undefined;
  const row = await one("SELECT * FROM auth_tokens WHERE token_hash = ?", hash) as unknown as TokenRow;
  return toToken(row);
}

export async function pendingInvitationFor(email: string, now = new Date()): Promise<OneTimeToken | undefined> {
  const row = await one(`
    SELECT * FROM auth_tokens WHERE kind = 'INVITE' AND email = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
    ORDER BY created_at DESC LIMIT 1
  `, normaliseEmail(email), now.toISOString()) as TokenRow | undefined;
  return row ? toToken(row) : undefined;
}

export async function markTokenUsed(id: string, now = new Date()): Promise<void> {
  await run("UPDATE auth_tokens SET used_at = COALESCE(used_at, ?) WHERE id = ?", now.toISOString(), id);
}

export async function listInvitations(workspace: WorkspaceId, now = new Date()): Promise<OneTimeToken[]> {
  return (await all<TokenRow>(`
    SELECT * FROM auth_tokens WHERE kind = 'INVITE' AND workspace_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ? ORDER BY created_at DESC
  `, workspace, now.toISOString())).map(toToken);
}

export async function cancelToken(id: string, now = new Date()): Promise<OneTimeToken | undefined> {
  await run("UPDATE auth_tokens SET cancelled_at = COALESCE(cancelled_at, ?) WHERE id = ? AND used_at IS NULL", now.toISOString(), id);
  return getTokenRecord(id);
}
