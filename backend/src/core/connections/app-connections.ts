import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { all, one, run } from "../../infrastructure/persistence/database.js";
import { getAccount, type Account } from "../accounts/account-store.js";
import { secretKey } from "../settings/secret-box.js";
import { BASIC_SCOPES, SCOPES, SOURCE_SCOPE, readScopes, writeScopes, type Scope } from "./scopes.js";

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

export interface AppRequest { name: string; client: string; redirect: string; challenge: string; state?: string | undefined; scopes: Scope[]; until: number }

/** Checks where the answer would go: before this, nobody can be sent anywhere. */
export function checkRedirect(clientId: string, redirect: string): void {
  if (!readClient(clientId).redirects.some((registered) => sameRedirect(registered, redirect))) {
    throw new OAuthError("invalid_request", "The app asked to return to an address that it did not register.");
  }
}

export function createRequest(input: { clientId: string; redirect: string; challenge: string; state?: string | undefined; scopes: Scope[] }, now = Date.now()): string {
  return seal("request", encode({
    name: readClient(input.clientId).name, client: clientHash(input.clientId), redirect: input.redirect, challenge: input.challenge, state: input.state, scopes: input.scopes, until: now + REQUEST_MS,
  } satisfies AppRequest));
}

export function readRequest(sealed: string, now = Date.now()): AppRequest | undefined {
  const payload = open("request", sealed);
  const request = payload ? decode<AppRequest>(payload) : undefined;
  // One that began just before the permissions were told apart.
  if (request) request.scopes ??= [...BASIC_SCOPES];
  return request && request.until > now ? request : undefined;
}

interface Row {
  id: string; user_id: string; client_id: string; client_name: string; redirect_uri: string; challenge: string | null; code_expires_at: string;
  generation: number; renewed_at: string | null; expires_at: string | null; created_at: string; last_used_at: string | null; scopes: string;
}

const iso = (time: number) => new Date(time).toISOString();

/** A person allowed it: the code that the app changes for its access. The code of the tests is only given when the person also says so. */
export async function allow(request: AppRequest, userId: string, source: boolean, now = Date.now()): Promise<string> {
  await run("DELETE FROM app_connections WHERE (renewed_at IS NULL AND code_expires_at < ?) OR expires_at < ?", iso(now), iso(now));
  const id = randomUUID();
  const scopes = request.scopes.filter((scope) => scope !== SOURCE_SCOPE || source);
  await run(`
    INSERT INTO app_connections (id, user_id, client_id, client_name, redirect_uri, challenge, code_expires_at, generation, created_at, scopes) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `, id, userId, request.client, request.name, request.redirect, request.challenge, iso(now + CODE_MS), iso(now), writeScopes(scopes));
  return seal("code", id);
}

export interface Tokens { access_token: string; refresh_token: string; expires_in: number; scope: string }

/** Which server a token is for. One of another address is not valid here. */
const audienceOf = (resource: string) => createHash("sha256").update(resource).digest("base64url").slice(0, 22);

function tokensOf(row: Pick<Row, "id" | "scopes">, resource: string, generation: number, now: number): Tokens {
  const { id } = row;
  return {
    access_token: seal("access", `${id}.${(now + ACCESS_MS).toString(36)}.${audienceOf(resource)}`),
    // The same for the same renewal, so two renewals at once do not cancel each other.
    refresh_token: seal("refresh", `${id}.${generation}`),
    expires_in: ACCESS_MS / 1000,
    scope: writeScopes(readScopes(row.scopes)),
  };
}

const refused = () => new OAuthError("invalid_grant", "This permission is not valid any more. Connect the app again.");

async function activeAccount(row: Row): Promise<Account | undefined> {
  const account = await getAccount(row.user_id);
  return account?.status === "ACTIVE" ? account : undefined;
}

export async function exchangeCode(input: { code: string; clientId: string; redirect: string; verifier: string; resource: string }, now = Date.now()): Promise<Tokens> {
  const id = open("code", input.code);
  const row = id ? await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined : undefined;
  if (!row || row.client_id !== clientHash(input.clientId) || row.redirect_uri !== input.redirect || Date.parse(row.code_expires_at) <= now) throw refused();
  if (createHash("sha256").update(input.verifier).digest("base64url") !== row.challenge || !await activeAccount(row)) throw refused();
  // Only one can take the code.
  const taken = await one(
    "UPDATE app_connections SET challenge = NULL, generation = 1, renewed_at = ?, expires_at = ? WHERE id = ? AND challenge IS NOT NULL RETURNING id", iso(now), iso(now + UNUSED_MS), row.id,
  );
  if (!taken) throw refused();
  return tokensOf(row, input.resource, 1, now);
}

export async function renew(input: { refresh: string; clientId: string; resource: string }, now = Date.now()): Promise<Tokens> {
  const [id, used] = open("refresh", input.refresh)?.split(".") ?? [];
  const row = id ? await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined : undefined;
  if (!row || !row.expires_at || Date.parse(row.expires_at) <= now || row.client_id !== clientHash(input.clientId) || !await activeAccount(row)) throw refused();
  const generation = Number(used);

  if (generation === row.generation) {
    await run("UPDATE app_connections SET generation = ?, renewed_at = ?, expires_at = ? WHERE id = ? AND generation = ?", generation + 1, iso(now), iso(now + UNUSED_MS), row.id, generation);
    return tokensOf(row, input.resource, generation + 1, now);
  }
  if (generation === row.generation - 1 && now - Date.parse(row.renewed_at ?? row.created_at) <= RENEW_GRACE_MS) return tokensOf(row, input.resource, row.generation, now);

  // An old one used again: someone else may have it.
  await run("DELETE FROM app_connections WHERE id = ?", row.id);
  throw refused();
}

export interface Access { connectionId: string; client: string; account: Account; scopes: Scope[] }
/** Why a token was not accepted, for the log of the server: whoever asks is only told that it is not valid. */
export type AccessRefusal = "unknown_token" | "other_audience" | "expired" | "revoked";

/** Who asks with this token, when its connection is still allowed. What it may do is read now: a change is at once. */
export async function resolveAccess(token: string, resource: string, now = Date.now()): Promise<Access | AccessRefusal> {
  const [id, until, audience] = open("access", token)?.split(".") ?? [];
  if (!id || !until) return "unknown_token";
  if (audience !== audienceOf(resource)) return "other_audience";
  if (Number.parseInt(until, 36) <= now) return "expired";
  const row = await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined;
  const account = row && await activeAccount(row);
  if (!row || !account) return "revoked";
  if (!row.last_used_at || now - Date.parse(row.last_used_at) > USED_EVERY_MS) await run("UPDATE app_connections SET last_used_at = ? WHERE id = ?", iso(now), id);
  return { connectionId: id, client: row.client_name, account, scopes: readScopes(row.scopes) };
}

export interface AppConnection { id: string; name: string; createdAt: string; lastUsedAt?: string | undefined; source: boolean }

export async function listConnections(userId: string, now = Date.now()): Promise<AppConnection[]> {
  const rows = await all("SELECT * FROM app_connections WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC", userId, iso(now)) as unknown as Row[];
  return rows.map((row) => ({ id: row.id, name: row.client_name, createdAt: row.created_at, lastUsedAt: row.last_used_at ?? undefined, source: readScopes(row.scopes).includes(SOURCE_SCOPE) }));
}

/** The name of the app that was disconnected, if it was of that person. */
export async function revokeConnection(id: string, userId: string): Promise<string | undefined> {
  return (await one<{ client_name: string }>("DELETE FROM app_connections WHERE id = ? AND user_id = ? RETURNING client_name", id, userId))?.client_name;
}

/** Its owner lets a connected app read the code of the tests, or stops it. */
export async function changeSourceAccess(id: string, userId: string, source: boolean): Promise<string | undefined> {
  const row = await one("SELECT * FROM app_connections WHERE id = ? AND user_id = ?", id, userId) as Row | undefined;
  if (!row) return undefined;
  const scopes = SCOPES.filter((scope) => (scope === SOURCE_SCOPE ? source : readScopes(row.scopes).includes(scope)));
  await run("UPDATE app_connections SET scopes = ? WHERE id = ? AND user_id = ?", writeScopes(scopes), id, userId);
  return row.client_name;
}
