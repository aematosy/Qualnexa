import { createHmac, timingSafeEqual } from "node:crypto";

import { secretKey } from "../settings/secret-box.js";

/** What AI apps hold: signed here, so it cannot be made or changed outside. */

/** An answer of the protocol of OAuth: `error` is one of its codes. */
export class OAuthError extends Error {
  constructor(readonly error: string, message: string) { super(message); }
}

type Kind = "client" | "request" | "code" | "access" | "refresh";

function sign(kind: Kind, payload: string): string {
  return createHmac("sha256", secretKey()).update(`app-connection\u001f${kind}\u001f${payload}`).digest("base64url");
}

export function seal(kind: Kind, payload: string): string {
  return `${payload}.${sign(kind, payload)}`;
}

export function open(kind: Kind, sealed: string): string | undefined {
  const at = sealed.lastIndexOf(".");
  if (at < 1) return undefined;
  const payload = sealed.slice(0, at);
  const expected = Buffer.from(sign(kind, payload));
  const given = Buffer.from(sealed.slice(at + 1));
  return given.length === expected.length && timingSafeEqual(given, expected) ? payload : undefined;
}
