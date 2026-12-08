import {
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

export type Role = "ADMIN" | "MEMBER";
export type AccountStatus = "ACTIVE" | "DISABLED";
export type IdentityProvider = "google" | "github";
export type TokenKind = "VERIFY" | "INVITE" | "RESET";

/** A user as the rest of the system sees it (no password hash). */
export interface Account {
  id: string;
  email: string;
  name: string;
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
  email: string;
  name: string;
  password_hash: string | null;
  role: Role;
  status: AccountStatus;
  email_verified_at: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface OneTimeToken {
  id: string;
  kind: TokenKind;
  email: string;
  userId?: string | undefined;
  role?: Role | undefined;
  invitedBy?: string | undefined;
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

function db() {
  return getDatabase();
}

/** Runs `work` in an IMMEDIATE transaction (serialises concurrent writers). */
export function inTransaction<T>(work: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db().exec("COMMIT");
    return result;
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
}

function providersOf(userId: string): IdentityProvider[] {
  return (db().prepare("SELECT provider FROM user_identities WHERE user_id = ? ORDER BY provider").all(userId) as Array<{ provider: IdentityProvider }>).map((row) => row.provider);
}

function toAccount(row: UserRow): Account {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    verified: Boolean(row.email_verified_at),
    hasPassword: Boolean(row.password_hash),
    providers: providersOf(row.id),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? undefined,
  };
}

// ---------------------------------------------------------------- users

export function countUsers(): number {
  return (db().prepare("SELECT COUNT(*) AS total FROM users").get() as { total: number }).total;
}

export function getAccount(id: string): Account | undefined {
  const row = db().prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  return row ? toAccount(row) : undefined;
}

export function findAccountByEmail(email: string): Account | undefined {
  const row = db().prepare("SELECT * FROM users WHERE email = ?").get(normaliseEmail(email)) as UserRow | undefined;
  return row ? toAccount(row) : undefined;
}

export function passwordHashOf(userId: string): string | undefined {
  const row = db().prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as { password_hash: string | null } | undefined;
  return row?.password_hash ?? undefined;
}

export function listAccounts(): Account[] {
  return (db().prepare("SELECT * FROM users ORDER BY created_at").all() as unknown as UserRow[]).map(toAccount);
}

export function createAccount(input: {
  email: string;
  name: string;
  role: Role;
  passwordHash?: string | undefined;
  verified: boolean;
}, now = new Date()): Account {
  const id = randomUUID();
  const at = now.toISOString();

  try {
    db().prepare(`
      INSERT INTO users (id, email, name, password_hash, role, status, email_verified_at, created_at)
      VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
    `).run(id, normaliseEmail(input.email), input.name.trim(), input.passwordHash ?? null, input.role, input.verified ? at : null, at);
  } catch (error) {
    if (String(error).includes("UNIQUE")) throw new AccountError(409, "exists", "An account with this email already exists.");
    throw error;
  }

  return getAccount(id) as Account;
}

export function updateProfile(userId: string, changes: { name?: string; passwordHash?: string | null; verified?: boolean }, now = new Date()): Account {
  if (changes.name !== undefined) db().prepare("UPDATE users SET name = ? WHERE id = ?").run(changes.name.trim(), userId);
  if (changes.passwordHash !== undefined) db().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(changes.passwordHash, userId);
  if (changes.verified) db().prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").run(now.toISOString(), userId);
  const account = getAccount(userId);
  if (!account) throw new AccountError(404, "not_found", "Account not found.");
  return account;
}

export function recordLogin(userId: string, now = new Date()): void {
  db().prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now.toISOString(), userId);
}

function otherActiveAdmins(userId: string): number {
  return (db().prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND id <> ?").get(userId) as { total: number }).total;
}

/** Changes role and/or status; never leaves the instance without an active ADMIN. */
export function updateMembership(userId: string, changes: { role?: Role; status?: AccountStatus }): Account {
  return inTransaction(() => {
    const current = getAccount(userId);
    if (!current) throw new AccountError(404, "not_found", "User not found.");

    const losesAdmin = current.role === "ADMIN" && current.status === "ACTIVE"
      && ((changes.role !== undefined && changes.role !== "ADMIN") || changes.status === "DISABLED");

    if (losesAdmin && otherActiveAdmins(userId) === 0) {
      throw new AccountError(409, "last_admin", "At least one active administrator must remain.");
    }

    if (changes.role) db().prepare("UPDATE users SET role = ? WHERE id = ?").run(changes.role, userId);
    if (changes.status) db().prepare("UPDATE users SET status = ? WHERE id = ?").run(changes.status, userId);
    if (changes.status === "DISABLED") revokeUserSessions(userId);

    return getAccount(userId) as Account;
  });
}

// ---------------------------------------------------------------- identities

export function findAccountByIdentity(provider: IdentityProvider, subject: string): Account | undefined {
  const row = db().prepare("SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?").get(provider, subject) as { user_id: string } | undefined;
  return row ? getAccount(row.user_id) : undefined;
}

export function linkIdentity(userId: string, provider: IdentityProvider, subject: string, email: string, now = new Date()): void {
  db().prepare(`
    INSERT INTO user_identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(provider, subject) DO NOTHING
  `).run(provider, subject, userId, normaliseEmail(email), now.toISOString());
}

// ---------------------------------------------------------------- sessions

export function createSession(userId: string, days: number, userAgent?: string, now = new Date()): string {
  const token = newToken();
  const at = now.toISOString();
  db().prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)")
    .run(hashToken(token), userId, at, at, new Date(now.getTime() + days * 86_400_000).toISOString(), userAgent?.slice(0, 200) ?? null);
  return token;
}

/**
 * The active, verified account behind a session token, or undefined.
 * Expiry slides: each use (at most once a minute) pushes it `days` ahead.
 */
export function resolveSession(token: string | undefined, days: number, now = new Date()): Account | undefined {
  if (!token) return undefined;
  const hash = hashToken(token);
  const row = db().prepare("SELECT user_id, last_seen_at, expires_at FROM sessions WHERE token_hash = ?").get(hash) as { user_id: string; last_seen_at: string; expires_at: string } | undefined;

  if (!row) return undefined;

  if (Date.parse(row.expires_at) <= now.getTime()) {
    db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
    return undefined;
  }

  const account = getAccount(row.user_id);
  if (!account || account.status !== "ACTIVE" || !account.verified) return undefined;

  if (now.getTime() - Date.parse(row.last_seen_at) > 60_000) {
    db().prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?")
      .run(now.toISOString(), new Date(now.getTime() + days * 86_400_000).toISOString(), hash);
  }

  return account;
}

export function revokeSession(token: string): void {
  db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

/** Closes every session of a user, except `keepToken` when given. */
export function revokeUserSessions(userId: string, keepToken?: string): number {
  const result = keepToken
    ? db().prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(userId, hashToken(keepToken))
    : db().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  return Number(result.changes);
}

export function countUserSessions(userId: string): number {
  return (db().prepare("SELECT COUNT(*) AS total FROM sessions WHERE user_id = ?").get(userId) as { total: number }).total;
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
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at ?? undefined,
    cancelledAt: row.cancelled_at ?? undefined,
  };
}

/** Issues a one-time token; pending tokens of the same kind and email are cancelled. */
export function issueToken(input: {
  kind: TokenKind;
  email: string;
  ttlMs: number;
  userId?: string | undefined;
  role?: Role | undefined;
  invitedBy?: string | undefined;
}, now = new Date()): { token: string; record: OneTimeToken } {
  const email = normaliseEmail(input.email);
  const at = now.toISOString();
  db().prepare("UPDATE auth_tokens SET cancelled_at = ? WHERE kind = ? AND email = ? AND used_at IS NULL AND cancelled_at IS NULL").run(at, input.kind, email);

  const token = newToken();
  const id = randomUUID();
  db().prepare(`
    INSERT INTO auth_tokens (id, token_hash, kind, email, user_id, role, invited_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, hashToken(token), input.kind, email, input.userId ?? null, input.role ?? null, input.invitedBy ?? null, at, new Date(now.getTime() + input.ttlMs).toISOString());

  return { token, record: getTokenRecord(id) as OneTimeToken };
}

export function getTokenRecord(id: string): OneTimeToken | undefined {
  const row = db().prepare("SELECT * FROM auth_tokens WHERE id = ?").get(id) as TokenRow | undefined;
  return row ? toToken(row) : undefined;
}

/** The pending, unexpired token of this kind, without using it. */
export function peekToken(kind: TokenKind, token: string, now = new Date()): OneTimeToken | undefined {
  const row = db().prepare(`
    SELECT * FROM auth_tokens WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
  `).get(hashToken(token), kind, now.toISOString()) as TokenRow | undefined;
  return row ? toToken(row) : undefined;
}

/** Marks the token used if it is still pending; undefined when it was not (atomic). */
export function consumeToken(kind: TokenKind, token: string, now = new Date()): OneTimeToken | undefined {
  const hash = hashToken(token);
  const at = now.toISOString();
  const result = db().prepare(`
    UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
  `).run(at, hash, kind, at);

  if (Number(result.changes) !== 1) return undefined;
  const row = db().prepare("SELECT * FROM auth_tokens WHERE token_hash = ?").get(hash) as unknown as TokenRow;
  return toToken(row);
}

export function pendingInvitationFor(email: string, now = new Date()): OneTimeToken | undefined {
  const row = db().prepare(`
    SELECT * FROM auth_tokens WHERE kind = 'INVITE' AND email = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
    ORDER BY created_at DESC LIMIT 1
  `).get(normaliseEmail(email), now.toISOString()) as TokenRow | undefined;
  return row ? toToken(row) : undefined;
}

export function markTokenUsed(id: string, now = new Date()): void {
  db().prepare("UPDATE auth_tokens SET used_at = COALESCE(used_at, ?) WHERE id = ?").run(now.toISOString(), id);
}

export function listInvitations(now = new Date()): OneTimeToken[] {
  return (db().prepare(`
    SELECT * FROM auth_tokens WHERE kind = 'INVITE' AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ? ORDER BY created_at DESC
  `).all(now.toISOString()) as unknown as TokenRow[]).map(toToken);
}

export function cancelToken(id: string, now = new Date()): OneTimeToken | undefined {
  db().prepare("UPDATE auth_tokens SET cancelled_at = COALESCE(cancelled_at, ?) WHERE id = ? AND used_at IS NULL").run(now.toISOString(), id);
  return getTokenRecord(id);
}
