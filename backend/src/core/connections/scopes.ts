/** What a person can let an AI app do. Each one is asked and given apart; there is none for everything. */

export const BASIC_SCOPES = ["mcp:projects:read", "mcp:runs:read", "mcp:reports:read", "mcp:artifacts:read"] as const;
/** The code of the tests: never part of the basic permission. */
export const SOURCE_SCOPE = "mcp:source:read";
export const SCOPES = [...BASIC_SCOPES, SOURCE_SCOPE] as const;
export type Scope = (typeof SCOPES)[number];

/** What apps connected before 1.35 ask for. It never included knowing that it read code, so it does not give it. */
const EARLIER_SCOPE = "qualnexa.read";

const known = (value: string): value is Scope => (SCOPES as readonly string[]).includes(value);

/** In the order of the list, without repeating nor what does not exist here. */
export function readScopes(text: string): Scope[] {
  const words = new Set(text.split(/\s+/).flatMap((word) => (word === EARLIER_SCOPE ? [...BASIC_SCOPES] : known(word) ? [word] : [])));
  return SCOPES.filter((scope) => words.has(scope));
}

export const writeScopes = (scopes: readonly Scope[]): string => scopes.join(" ");

/** What an app asks for: nothing said is the basic; something that is not of here, nothing. */
export function askedScopes(text: string): Scope[] {
  return text.trim() ? readScopes(text) : [...BASIC_SCOPES];
}
