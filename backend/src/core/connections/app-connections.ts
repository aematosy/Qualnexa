import { createHash, randomUUID } from "node:crypto";

import { all, one, run, transaction } from "../../infrastructure/persistence/database.js";
import { getAccount, type Account } from "../accounts/account-store.js";
import { identityOf, redirectWithoutPort, type Client, type Registration } from "./client-identity.js";
import { SCOPES, SOURCE_SCOPE, readScopes, writeScopes, type Scope } from "./scopes.js";
import { OAuthError, open, seal } from "./sealed.js";

/**
 * Permission for an AI app to read this Qualnexa in the name of a person
 * (OAuth 2.1 for public clients, with PKCE).
 * - `app_grants`: the connection. One for each app and person, with what it may read.
 * - `app_connections`: each time that the app signed in with it (one computer, one token that is renewed). It never may more than its connection.
 * - `app_consents`: everything that the person decided about it. Only added to.
 */

const CODE_MS = 2 * 60_000;
const REQUEST_MS = 10 * 60_000;
export const ACCESS_MS = 60 * 60_000;
const UNUSED_MS = 90 * 24 * 60 * 60_000;
/** Two copies of an app may renew at the same time. */
const RENEW_GRACE_MS = 60_000;
const USED_EVERY_MS = 60_000;

/** Sign-ins of one connection that are kept: more than the computers of a person. */
const MAX_SIGN_INS = 20;

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = <T>(value: string) => JSON.parse(Buffer.from(value, "base64url").toString()) as T;

const clientHash = (id: string) => createHash("sha256").update(id).digest("hex");

export interface AppRequest {
  name: string; client: string; identity: string; registration: Registration; host?: string | undefined;
  redirect: string; challenge: string; state?: string | undefined; scopes: Scope[]; until: number;
}

export function createRequest(input: { clientId: string; client: Client; redirect: string; challenge: string; state?: string | undefined; scopes: Scope[] }, now = Date.now()): string {
  const { client, clientId, redirect, challenge, state, scopes } = input;
  return seal("request", encode({
    name: client.name, client: clientHash(clientId), identity: identityOf(clientId, client, redirect), registration: client.registration, host: client.host, redirect, challenge, state, scopes, until: now + REQUEST_MS,
  } satisfies AppRequest));
}

export function readRequest(sealed: string, now = Date.now()): AppRequest | undefined {
  const payload = open("request", sealed);
  const request = payload ? decode<AppRequest>(payload) : undefined;
  // One that began before this version lacks its identity: the app asks again.
  return request?.identity && request.until > now ? request : undefined;
}

interface Row {
  id: string; user_id: string; client_id: string; redirect_uri: string; challenge: string | null; code_expires_at: string;
  generation: number; renewed_at: string | null; expires_at: string | null; created_at: string; scopes: string; grant_id: string | null;
}

interface GrantRow {
  id: string; user_id: string; identity: string; registration: Registration; client_name: string; client_host: string | null; redirect_uri: string; scopes: string;
  created_at: string; connected_at: string; last_used_at: string | null; revoked_at: string | null;
}

const iso = (time: number) => new Date(time).toISOString();
const ALIVE = "EXISTS (SELECT 1 FROM app_connections WHERE grant_id = app_grants.id AND expires_at > ?)";

export type ConsentAction = "CONNECTED" | "CONNECTED_AGAIN" | "PERMISSIONS_CHANGED" | "DISCONNECTED";

async function noteConsent(grant: string, action: ConsentAction, scopes: readonly Scope[], now: number): Promise<void> {
  await run("INSERT INTO app_consents (id, grant_id, at, action, scopes) VALUES (?, ?, ?, ?, ?)", randomUUID(), grant, iso(now), action, writeScopes(scopes));
}

/** The connections of this app from before it could prove who it is: they are of the same one if it returns to the same place. */
async function earlierGrants({ registration, name, redirect }: AppRequest, userId: string, now: number): Promise<Array<GrantRow & { alive: boolean }>> {
  if (registration !== "CIMD") return [];
  const place = redirect.startsWith("https:") ? `%|${likeOf(redirect)}` : `dcr:${likeOf(name)}%|${likeOf(redirectWithoutPort(redirect))}`;
  return all<GrantRow & { alive: boolean }>(`SELECT *, (revoked_at IS NULL AND ${ALIVE}) AS alive FROM app_grants WHERE user_id = ? AND registration = 'DCR' AND identity LIKE ? ORDER BY connected_at DESC`, iso(now), userId, place);
}

/** The connection that this app already has, and the others of its own that become part of it. */
async function currentGrant(request: AppRequest, userId: string, now: number): Promise<{ row: GrantRow; alive: boolean; others: GrantRow[] } | undefined> {
  const same = await one<GrantRow & { alive: boolean }>(`SELECT *, (revoked_at IS NULL AND ${ALIVE}) AS alive FROM app_grants WHERE user_id = ? AND identity = ?`, iso(now), userId, request.identity);
  const [row, ...others] = [...(same ? [same] : []), ...await earlierGrants(request, userId, now)];
  return row && { row, alive: row.alive, others };
}

/** One row for one app: the sign-ins and the history of the other pass to it. Its permissions do not. */
async function absorb(other: GrantRow, grant: string): Promise<void> {
  await run("UPDATE app_connections SET grant_id = ? WHERE grant_id = ?", grant, other.id);
  await run("UPDATE app_consents SET grant_id = ? WHERE grant_id = ?", grant, other.id);
  await run("UPDATE app_grants SET created_at = LEAST(created_at, ?) WHERE id = ?", other.created_at, grant);
  await run("DELETE FROM app_grants WHERE id = ?", other.id);
}

const likeOf = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/** What the person sees that this app already may do. */
export async function scopesNow(request: AppRequest, userId: string, now = Date.now()): Promise<Scope[] | undefined> {
  const current = await currentGrant(request, userId, now);
  return current?.alive ? readScopes(current.row.scopes) : undefined;
}

export interface Allowed { code: string; action: ConsentAction; added: Scope[]; removed: Scope[] }

/**
 * A person allowed it: the code that the app changes for its access. An app
 * that was connected keeps its connection, with the new permissions. The code
 * of the tests is only given when the person also says so.
 */
export async function allow(request: AppRequest, userId: string, source: boolean, now = Date.now()): Promise<Allowed> {
  return transaction(async () => {
    await run("DELETE FROM app_connections WHERE (renewed_at IS NULL AND code_expires_at < ?) OR expires_at < ?", iso(now), iso(now));
    const given = request.scopes.filter((scope) => scope !== SOURCE_SCOPE || source);
    const current = await currentGrant(request, userId, now);
    const before = current?.alive ? readScopes(current.row.scopes) : [];
    // What was asked now is what the person decides now; the rest stays.
    const scopes = SCOPES.filter((scope) => given.includes(scope) || (before.includes(scope) && !request.scopes.includes(scope)));
    const added = scopes.filter((scope) => !before.includes(scope));
    const removed = before.filter((scope) => !scopes.includes(scope));
    const action: ConsentAction = !current?.alive ? "CONNECTED" : added.length + removed.length > 0 ? "PERMISSIONS_CHANGED" : "CONNECTED_AGAIN";

    const grant = current?.row.id ?? randomUUID();
    if (current) {
      await run(
        "UPDATE app_grants SET identity = ?, registration = ?, client_name = ?, client_host = ?, redirect_uri = ?, scopes = ?, revoked_at = NULL, connected_at = ? WHERE id = ?",
        request.identity, request.registration, request.name, request.host ?? null, request.redirect, writeScopes(scopes), current.alive ? current.row.connected_at : iso(now), grant,
      );
    } else {
      await run(`
        INSERT INTO app_grants (id, user_id, identity, registration, client_name, client_host, redirect_uri, scopes, created_at, connected_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, grant, userId, request.identity, request.registration, request.name, request.host ?? null, request.redirect, writeScopes(scopes), iso(now), iso(now));
    }
    for (const other of current?.others ?? []) await absorb(other, grant);
    await noteConsent(grant, action, scopes, now);

    const id = randomUUID();
    await run(`
      INSERT INTO app_connections (id, user_id, client_id, client_name, redirect_uri, challenge, code_expires_at, generation, created_at, scopes, grant_id) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `, id, userId, request.client, request.name, request.redirect, request.challenge, iso(now + CODE_MS), iso(now), writeScopes(given), grant);
    await run("DELETE FROM app_connections WHERE id IN (SELECT id FROM app_connections WHERE grant_id = ? ORDER BY created_at DESC, id OFFSET ?)", grant, MAX_SIGN_INS);
    return { code: seal("code", id), action, added, removed };
  }, `app-grant:${userId}`);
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
    scope: row.scopes,
  };
}

const refused = () => new OAuthError("invalid_grant", "This permission is not valid any more. Connect the app again.");

async function activeAccount(row: Row): Promise<Account | undefined> {
  const account = await getAccount(row.user_id);
  return account?.status === "ACTIVE" ? account : undefined;
}

/** A sign-in may what it asked for, while its connection still may. */
async function scopesOf(row: Row): Promise<Scope[]> {
  const grant = row.grant_id ? await one<GrantRow>("SELECT * FROM app_grants WHERE id = ? AND revoked_at IS NULL", row.grant_id) : undefined;
  if (!grant) throw refused();
  const allowed = readScopes(grant.scopes);
  return readScopes(row.scopes).filter((scope) => allowed.includes(scope));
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
  return tokensOf({ id: row.id, scopes: writeScopes(await scopesOf(row)) }, input.resource, 1, now);
}

export async function renew(input: { refresh: string; clientId: string; resource: string }, now = Date.now()): Promise<Tokens> {
  const [id, used] = open("refresh", input.refresh)?.split(".") ?? [];
  const row = id ? await one("SELECT * FROM app_connections WHERE id = ?", id) as Row | undefined : undefined;
  if (!row || !row.expires_at || Date.parse(row.expires_at) <= now || row.client_id !== clientHash(input.clientId) || !await activeAccount(row)) throw refused();
  const generation = Number(used);
  const current = { id: row.id, scopes: writeScopes(await scopesOf(row)) };

  if (generation === row.generation) {
    await run("UPDATE app_connections SET generation = ?, renewed_at = ?, expires_at = ? WHERE id = ? AND generation = ?", generation + 1, iso(now), iso(now + UNUSED_MS), row.id, generation);
    return tokensOf(current, input.resource, generation + 1, now);
  }
  if (generation === row.generation - 1 && now - Date.parse(row.renewed_at ?? row.created_at) <= RENEW_GRACE_MS) return tokensOf(current, input.resource, row.generation, now);

  // An old one used again: someone else may have it. The other computers of this person go on.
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
  const grant = row?.grant_id ? await one<GrantRow>("SELECT * FROM app_grants WHERE id = ? AND revoked_at IS NULL", row.grant_id) : undefined;
  const account = row && await activeAccount(row);
  if (!row || !grant || !account) return "revoked";
  if (!grant.last_used_at || now - Date.parse(grant.last_used_at) > USED_EVERY_MS) await run("UPDATE app_grants SET last_used_at = ? WHERE id = ?", iso(now), grant.id);
  const allowed = readScopes(grant.scopes);
  return { connectionId: grant.id, client: grant.client_name, account, scopes: readScopes(row.scopes).filter((scope) => allowed.includes(scope)) };
}

export interface AppConnection {
  id: string; name: string; status: "ACTIVE"; registration: Registration; host?: string | undefined; createdAt: string; connectedAt: string; lastUsedAt?: string | undefined;
  scopes: Scope[]; source: boolean; /** How many times it is signed in now: one for each computer, or more. */ sessions: number; history: { at: string; action: ConsentAction; scopes: Scope[] }[];
}

const HISTORY = 20;

/** The apps that can come in now, each one once. */
export async function listConnections(userId: string, now = Date.now()): Promise<AppConnection[]> {
  const rows = await all<GrantRow>(`SELECT * FROM app_grants WHERE user_id = ? AND revoked_at IS NULL AND ${ALIVE} ORDER BY connected_at DESC`, userId, iso(now));
  const consents = await all<{ grant_id: string; at: string; action: ConsentAction; scopes: string }>("SELECT * FROM app_consents WHERE grant_id = ANY(?) ORDER BY at DESC", rows.map((row) => row.id));
  const signedIn = await all<{ grant_id: string; sessions: number }>("SELECT grant_id, count(*)::int AS sessions FROM app_connections WHERE grant_id = ANY(?) AND expires_at > ? GROUP BY grant_id", rows.map((row) => row.id), iso(now));
  return rows.map((row) => {
    const scopes = readScopes(row.scopes);
    return {
      id: row.id, name: row.client_name, status: "ACTIVE", registration: row.registration, host: row.client_host ?? undefined, createdAt: row.created_at, connectedAt: row.connected_at, lastUsedAt: row.last_used_at ?? undefined,
      scopes, source: scopes.includes(SOURCE_SCOPE), sessions: signedIn.find((item) => item.grant_id === row.id)?.sessions ?? 0,
      history: consents.filter((item) => item.grant_id === row.id).slice(0, HISTORY).map((item) => ({ at: item.at, action: item.action, scopes: readScopes(item.scopes) })),
    };
  });
}

const ownGrant = (id: string, userId: string) => one<GrantRow>("SELECT * FROM app_grants WHERE id = ? AND user_id = ? AND revoked_at IS NULL", id, userId);

/** The name of the app that was disconnected, if it was of that person. What was allowed before stays written. */
export async function revokeConnection(id: string, userId: string, now = Date.now()): Promise<string | undefined> {
  return transaction(async () => {
    const grant = await ownGrant(id, userId);
    if (!grant) return undefined;
    await run("UPDATE app_grants SET revoked_at = ? WHERE id = ?", iso(now), id);
    await run("DELETE FROM app_connections WHERE grant_id = ?", id);
    await noteConsent(id, "DISCONNECTED", [], now);
    return grant.client_name;
  }, `app-grant:${userId}`);
}

/** Its owner lets a connected app read the code of the tests, or stops it. */
export async function changeSourceAccess(id: string, userId: string, source: boolean, now = Date.now()): Promise<string | undefined> {
  return transaction(async () => {
    const grant = await ownGrant(id, userId);
    if (!grant) return undefined;
    const before = readScopes(grant.scopes);
    if (before.includes(SOURCE_SCOPE) === source) return grant.client_name;
    const scopes = SCOPES.filter((scope) => (scope === SOURCE_SCOPE ? source : before.includes(scope)));
    await run("UPDATE app_grants SET scopes = ? WHERE id = ?", writeScopes(scopes), id);
    // Here it is said for the app, wherever it is.
    if (source) await run("UPDATE app_connections SET scopes = scopes || ? WHERE grant_id = ?", ` ${SOURCE_SCOPE}`, id);
    await noteConsent(id, "PERMISSIONS_CHANGED", scopes, now);
    return grant.client_name;
  }, `app-grant:${userId}`);
}
