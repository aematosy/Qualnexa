import { createHmac, timingSafeEqual } from "node:crypto";

import { secretKey } from "../settings/secret-box.js";

/** Long enough to read a report; afterwards its address asks for the session again. */
export const REPORT_ACCESS_MS = 8 * 60 * 60 * 1000;

function sign(executionId: string, index: number, expires: string): string {
  return createHmac("sha256", secretKey()).update(`report\u001f${executionId}\u001f${index}\u001f${expires}`).digest("base64url");
}

/**
 * Pass to read one report. A report is somebody else's page: it is shown
 * without the session of the visitor, so its address carries the permission.
 */
export function createReportPass(executionId: string, index: number, now = Date.now()): string {
  const expires = (now + REPORT_ACCESS_MS).toString(36);
  return `${index}.${expires}.${sign(executionId, index, expires)}`;
}

export type ReportPass = { index: number; expired: boolean } | undefined;

export function readReportPass(executionId: string, pass: string, now = Date.now()): ReportPass {
  const match = /^(\d{1,4})\.([a-z0-9]{1,12})\.([\w-]{43})$/.exec(pass);
  if (!match) return undefined;
  const index = Number(match[1]);
  const expected = Buffer.from(sign(executionId, index, match[2] as string));
  if (!timingSafeEqual(expected, Buffer.from(match[3] as string))) return undefined;
  return { index, expired: Number.parseInt(match[2] as string, 36) <= now };
}
