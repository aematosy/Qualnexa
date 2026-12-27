import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { all, one, run } from "../../infrastructure/persistence/database.js";
import { getAccount, type Account } from "../accounts/account-store.js";
import { secretKey } from "../settings/secret-box.js";

/**
 * Permission for an AI app to read this Qualnexa in the name of a person
 * (OAuth 2.1 for public clients, with PKCE). What an app holds is signed and
 * points to its row: deleting the row is what takes the access away.
 */

const CODE_MS = 2 * 60_000;
const REQUEST_MS = 10 * 60_000;
export const ACCESS_MS = 60 * 60_000;
const UNUSED_MS = 90 * 24 * 60 * 60_000;
/** Two copies of an app may renew at the same time. */
const RENEW_GRACE_MS = 60_000;
const USED_EVERY_MS = 60_000;

/** An answer of the protocol of OAuth: `error` is one of its codes. */
export class OAuthError extends Error {
  constructor(readonly error: string, message: string) { super(message); }
}

type Kind = "client" | "request" | "code" | "access" | "refresh";

function sign(kind: Kind, payload: string): string {
  return createHmac("sha256", secretKey()).update(`app-connection\u001f${kind}\u001f${payload}`).digest("base64url");
}

function seal(kind: Kind, payload: string): string {
  return `${payload}.${sign(kind, payload)}`;
}

function open(kind: Kind, sealed: string): string | undefined {
  const at = sealed.lastIndexOf(".");
  if (at < 1) return undefined;
  const payload = sealed.slice(0, at);
  const expected = Buffer.from(sign(kind, payload));
  const given = Buffer.from(sealed.slice(at + 1));
  return given.length === expected.length && timingSafeEqual(given, expected) ? payload : undefined;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = <T>(value: string) => JSON.parse(Buffer.from(value, "base64url").toString()) as T;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const APP_SCHEMES = new Set(["cursor:", "vscode:", "vscode-insiders:"]);

function redirectUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (value.length > 500 || url.hash || url.username || url.password) return undefined;
    return url.protocol === "https:" || APP_SCHEMES.has(url.protocol) || (url.protocol === "http:" && LOOPBACK.has(url.hostname)) ? url : undefined;
  } catch {
    return undefined;
  }
}

/** An app on a computer opens a different port each time. */
function sameRedirect(registered: string, given: string): boolean {
  if (registered === given) return true;
  const [left, right] = [redirectUrl(registered), redirectUrl(given)];
  return left?.protocol === "http:" && right?.protocol === "http:" && left.hostname === right.hostname && left.pathname === right.pathname && left.search === right.search;
}

interface Client { name: string; redirects: string[] }

/** The identity of the app travels inside its own id: nothing is stored until a person allows it. */
export function registerClient(name: string | undefined, redirects: string[]): string {
  if (redirects.length === 0 || redirects.length > 10 || !redirects.every(redirectUrl)) {
    throw new OAuthError("invalid_redirect_uri", "Use https addresses, or http ones of this same computer.");
  }
  const clean = name?.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 80);
  return seal("client", encode({ name: clean || "An AI app", redirects } satisfies Client));
}

function readClient(id: string): Client {
  const payload = open("client", id);
  if (!payload) throw new OAuthError("invalid_client", "This app is not registered here.");
  return decode<Client>(payload);
}

const clientHash = (id: string) => createHash("sha256").update(id).digest("hex");

export interface AppRequest { name: string; client: string; redirect: string; challenge: string; state?: string | undefined; until: number }

/** Checks where the answer would go: before this, nobody can be sent anywhere. */
export function checkRedirect(clientId: string, redirect: string): void {
  if (!readClient(clientId).redirects.some((registered) => sameRedirect(registered, redirect))) {
    throw new OAuthError("invalid_request", "The app asked to return to an address that it did not register.");
  }
}

export function createRequest(input: { clientId: string; redirect: string; challenge: string; state?: string | undefined }, now = Date.now()): string {
  return seal("request", encode({
    name: readClient(input.clientId).name, client: clientHash(input.clientId), redirect: input.redirect, challenge: input.challenge, state: input.state, until: now + REQUEST_MS,
  } satisfies AppRequest));
}

export function readRequest(sealed: string, now = Date.now()): AppRequest | undefined {
  const payload = open("request", sealed);
  const request = payload ? decode<AppRequest>(payload) : undefined;
  return request && request.until > now ? request : undefined;
}

interface Row {
  id: string; user_id: string; client_id: string; client_name: string; redirect_uri: string; challenge: string | null; code_expires_at: string;
  generation: number; renewed_at: string | null; expires_at: string | null; created_at: string; last_used_at: string | null;
}

const iso = (time: number) => new Date(time).toISOString();

/** A person allowed it: the code that the app changes for its access. */
export async function allow(request: AppRequest, userId: string, now = Date.now()): Promise<string> {
  await run("DELETE FROM app_connections WHERE (renewed_at IS NULL AND code_expires_at < ?) OR expires_at < ?", iso(now), iso(now));
  const id = randomUUID();
  await run(`
    INSERT INTO app_connections (id, user_id, client_id, client_name, redirect_uri, challenge, code_expires_at, generation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `, id, userId, request.client, request.name, request.redirect, request.challenge, iso(now + CODE_MS), iso(now));
  return seal("code", id);
}

export interface Tokens { access_token: string; refresh_token: string; expires_in: number }

function tokensOf(id: string, generation: number, now: number): Tokens {
  return {
    access_token: seal("access", `${id}.${(now + ACCESS_MS).toString(36)}`),
    // The same for the same renewal, so two renewals at once do not cancel each other.
    refresh_token: seal("refresh", `${id}.${generation}`),
    expires_in: ACCESS_MS / 1000,
  };
}

const refused = () => new OAuthError("invalid_grant", "This permission is not valid any more. Connect the app again.");

async function activeAccount(row: Row): Promise<Account | undefined> {
  const account = await getAccount(row.user_id);
  return account?.status === "ACTIVE" ? account : undefined;
}

export async function exchangeCode(input: { code: string; clientId: string; redirect: string; verifier: string }, now = Date.now()): Promise<Tokens> {
  const id = open("code", input.code);
  const row = id ? await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined : undefined;
  if (!row || row.client_id !== clientHash(input.clientId) || row.redirect_uri !== input.redirect || Date.parse(row.code_expires_at) <= now) throw refused();
  if (createHash("sha256").update(input.verifier).digest("base64url") !== row.challenge || !await activeAccount(row)) throw refused();
  // Only one can take the code.
  const taken = await one(
    "UPDATE app_connections SET challenge = NULL, generation = 1, renewed_at = ?, expires_at = ? WHERE id = ? AND challenge IS NOT NULL RETURNING id", iso(now), iso(now + UNUSED_MS), row.id,
  );
  if (!taken) throw refused();
  return tokensOf(row.id, 1, now);
}

export async function renew(input: { refresh: string; clientId: string }, now = Date.now()): Promise<Tokens> {
  const [id, used] = open("refresh", input.refresh)?.split(".") ?? [];
  const row = id ? await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined : undefined;
  if (!row || !row.expires_at || Date.parse(row.expires_at) <= now || row.client_id !== clientHash(input.clientId) || !await activeAccount(row)) throw refused();
  const generation = Number(used);

  if (generation === row.generation) {
    await run("UPDATE app_connections SET generation = ?, renewed_at = ?, expires_at = ? WHERE id = ? AND generation = ?", generation + 1, iso(now), iso(now + UNUSED_MS), row.id, generation);
    return tokensOf(row.id, generation + 1, now);
  }
  if (generation === row.generation - 1 && now - Date.parse(row.renewed_at ?? row.created_at) <= RENEW_GRACE_MS) return tokensOf(row.id, row.generation, now);

  // An old one used again: someone else may have it.
  await run("DELETE FROM app_connections WHERE id = ?", row.id);
  throw refused();
}

/** Who asks with this token, when its connection is still allowed. */
export async function resolveAccess(token: string, now = Date.now()): Promise<{ connectionId: string; account: Account } | undefined> {
  const [id, until] = open("access", token)?.split(".") ?? [];
  if (!id || !until || Number.parseInt(until, 36) <= now) return undefined;
  const row = await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined;
  const account = row && await activeAccount(row);
  if (!row || !account) return undefined;
  if (!row.last_used_at || now - Date.parse(row.last_used_at) > USED_EVERY_MS) await run("UPDATE app_connections SET last_used_at = ? WHERE id = ?", iso(now), id);
  return { connectionId: id, account };
}

export interface AppConnection { id: string; name: string; createdAt: string; lastUsedAt?: string | undefined }

export async function listConnections(userId: string, now = Date.now()): Promise<AppConnection[]> {
  const rows = await all("SELECT * FROM app_connections WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC", userId, iso(now)) as unknown as Row[];
  return rows.map((row) => ({ id: row.id, name: row.client_name, createdAt: row.created_at, lastUsedAt: row.last_used_at ?? undefined }));
}

export async function revokeConnection(id: string, userId: string): Promise<void> {
  await run("DELETE FROM app_connections WHERE id = ? AND user_id = ?", id, userId);
}
