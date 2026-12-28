import { z } from "zod";

import { publicFetch } from "../net/outbound-fetch.js";
import { OAuthError, open, seal } from "./sealed.js";

/**
 * Who an AI app says it is. Two ways:
 * - CIMD (preferred): its id is an https address, and what is written there
 *   says its name and where it returns. The address proves who it is.
 * - DCR (only for the apps that do not have that yet): it registers itself,
 *   and nothing proves the name that it gives.
 */

export type Registration = "CIMD" | "DCR";
export interface Client { name: string; redirects: string[]; registration: Registration; /** Who answers for it: only with CIMD. */ host?: string | undefined }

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
export function redirectWithoutPort(value: string): string {
  const url = redirectUrl(value);
  return url?.protocol === "http:" ? `http://${url.hostname}${url.pathname}${url.search}` : value;
}

const sameRedirect = (registered: string, given: string) =>
  registered === given || (redirectUrl(registered)?.protocol === "http:" && redirectUrl(given)?.protocol === "http:" && redirectWithoutPort(registered) === redirectWithoutPort(given));

const cleanName = (name: string | undefined) => name?.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 80) || "An AI app";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** DCR. The identity travels inside the id: nothing is stored until a person allows it. */
export function registerClient(name: string | undefined, redirects: string[]): string {
  if (redirects.length === 0 || redirects.length > 10 || !redirects.every(redirectUrl)) {
    throw new OAuthError("invalid_redirect_uri", "Use https addresses, or http ones of this same computer.");
  }
  return seal("client", encode({ name: cleanName(name), redirects }));
}

/** An address that can be the id of an app: always written the same way. */
function metadataUrl(id: string): URL {
  const wrong = new OAuthError("invalid_client", "The address of this app is not valid.");
  if (!URL.canParse(id) || id.length > 500) throw wrong;
  const url = new URL(id);
  if (url.href !== id || url.protocol !== "https:" || url.pathname === "/" || url.search || url.hash || url.username || url.password || url.port) throw wrong;
  return url;
}

const MAX_DOCUMENT = 10_240;
const TIMEOUT_MS = 5_000;
const MAX_CACHE_MS = 24 * 60 * 60_000;
const MAX_CACHED = 200;

const documentSchema = z.object({
  client_id: z.string(), client_name: z.string().max(500).optional(), redirect_uris: z.array(z.string()).min(1).max(20),
  token_endpoint_auth_method: z.literal("none").optional(), client_secret: z.never().optional(),
});

async function textOf(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_DOCUMENT) throw new Error("too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

export type ReadClient = (id: string, now?: number) => Promise<Client>;

/** `get` only reaches public addresses, checked when connecting, and does not follow redirects. */
export function clientReader(get: typeof publicFetch = publicFetch): ReadClient {
  const cache = new Map<string, { client: Client; until: number }>();

  return async (id, now = Date.now()) => {
    if (!id.startsWith("https://")) {
      const payload = open("client", id);
      if (!payload) throw new OAuthError("invalid_client", "This app is not registered here.");
      const { name, redirects } = JSON.parse(Buffer.from(payload, "base64url").toString()) as Pick<Client, "name" | "redirects">;
      return { name, redirects, registration: "DCR" };
    }

    const url = metadataUrl(id);
    const kept = cache.get(id);
    if (kept && kept.until > now) return kept.client;
    let response: Response | undefined;
    try {
      response = await get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status !== 200 || !/^application\/(?:[\w.-]+\+)?json\b/i.test(response.headers.get("content-type") ?? "")) throw new Error("not a document");
      const document = documentSchema.parse(JSON.parse(await textOf(response)));
      const redirects = document.redirect_uris.filter(redirectUrl);
      if (document.client_id !== id || redirects.length === 0) throw new Error("of another app");
      const client: Client = { name: cleanName(document.client_name), redirects, registration: "CIMD", host: url.hostname };

      const control = response.headers.get("cache-control") ?? "";
      const seconds = /no-store|no-cache/i.test(control) ? 0 : Number(/max-age=(\d+)/i.exec(control)?.[1] ?? 0);
      if (cache.size >= MAX_CACHED) cache.clear();
      if (seconds > 0) cache.set(id, { client, until: now + Math.min(seconds * 1_000, MAX_CACHE_MS) });
      return client;
    } catch {
      // Not why: this address is chosen by whoever asks.
      throw new OAuthError("invalid_client", "The information of this app could not be read at its address.");
    } finally {
      // Nobody is left waiting for the rest of an answer that is not used.
      if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => undefined);
    }
  };
}

/** Checks where the answer would go: before this, nobody can be sent anywhere. */
export function checkRedirect(client: Client, redirect: string): void {
  if (!client.redirects.some((registered) => sameRedirect(registered, redirect))) {
    throw new OAuthError("invalid_request", "The app asked to return to an address that it did not register.");
  }
}

/** The same app of the same person, each time that it asks. Without CIMD: its name and where it returns. */
export const identityOf = (clientId: string, client: Client, redirect: string): string =>
  client.registration === "CIMD" ? `cimd:${clientId}` : `dcr:${client.name}|${redirectWithoutPort(redirect)}`;
