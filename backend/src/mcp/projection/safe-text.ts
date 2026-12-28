import { redactSecrets } from "../../core/ai/redact.js";
import { hideLocalPaths } from "../../adapters/source/local-paths.js";

/** The names that people gave to their projects and tests: one line, without what a parametrised test carries inside. */
export function nameOf(value: unknown, max = 160): string | undefined {
  if (typeof value !== "string") return undefined;
  const line = value.split(/[\r\n]/, 1)[0]!.replace(/\p{C}+/gu, " ").trim();
  // pytest writes the data after the name, JUnit after its number.
  const plain = line.replace(/([\w)])\[.*\]$/, "$1[…]").replace(/^(\[\d+\])\s.+$/, "$1 …");
  const clean = hideLocalPaths(redactSecrets(plain));
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** An id to ask with later: as it is, or not at all. */
export function idOf(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 300 && !/[\p{C}]/u.test(value) && hideLocalPaths(redactSecrets(value)) === value ? value : undefined;
}

const VARIABLE = /^\s*(?:export\s+|set\s+|-D)?[A-Za-z_][\w.]{2,}=.*$/;
const PAGE = /<(?:!doctype|html|head|body|script|style|iframe|svg|form|table|div|span|input|meta|link)\b[\s\S]*(?:>|$)/i;

/**
 * A text with its code, for whoever may read the code. Even then, no
 * secrets, folders of a computer, variables of the environment or pages.
 */
export function textWithCode(value: string, max = 4_000): string {
  const text = redactSecrets(value).replace(PAGE, "[page left out]").split("\n").map((line) => (VARIABLE.test(line) ? "[variable left out]" : line)).join("\n")
    .replace(/(?:\[variable left out\]\n?){2,}/g, "[variables left out]\n");
  const clean = hideLocalPaths(text);
  return clean.length > max ? `${clean.slice(0, max)}\n… [cut]` : clean;
}
