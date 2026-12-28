import { redactSecrets } from "../../core/ai/redact.js";

/**
 * What a message or a line of a log says, told with words of Qualnexa. The
 * original is never copied: a text that is not understood gives nothing, so
 * code that looks like nothing known cannot pass. Only numbers, the name of
 * an error and the name of a file are taken from it.
 */

export interface Diagnosis {
  summary: string;
  errorType?: string | undefined;
  expected?: string | undefined;
  actual?: string | undefined;
  httpStatus?: number | undefined;
  timeoutMs?: number | undefined;
  file?: string | undefined;
  line?: number | undefined;
}

const SAYS: [RegExp, string][] = [
  [/strict mode violation/i, "The locator matches more than one element"],
  [/(?:no such element|NoSuchElement|(?:element|locator)\b.{0,80}\bnot found|unable to locate|never found it|waiting for (?:locator|selector))/i, "An element was not found on the page"],
  [/StaleElement|stale element/i, "The page changed and the element is not there any more"],
  [/(?:ElementClickIntercepted|intercepts pointer events|not clickable|being covered by)/i, "Another element covers the one to click"],
  [/not (?:visible|displayed)|ElementNotInteractable/i, "The element is not visible"],
  [/ECONNREFUSED|connection refused/i, "The connection was refused"],
  [/ENOTFOUND|UnknownHost|ERR_NAME_NOT_RESOLVED|getaddrinfo/i, "The address of the server was not found"],
  [/ECONNRESET|connection reset|socket hang up/i, "The connection was cut"],
  [/certificate|SSLHandshake|\bPKIX\b/i, "The certificate of the server was not accepted"],
  [/\b(?:unauthorized|invalid credentials|authentication failed)\b/i, "Access was not authorized"],
  [/Cannot find module|ModuleNotFoundError|No module named|ClassNotFound|NoClassDefFound|package .{1,80} does not exist/i, "A dependency is missing"],
  [/COMPILATION ERROR|compilation failure|cannot find symbol|SyntaxError|IndentationError/i, "The code does not compile"],
  [/command not found|is not recognized as an internal/i, "A command is not installed"],
  [/Executable doesn't exist|browser.{0,40}not (?:found|installed)|SessionNotCreated/i, "The browser could not be started"],
  [/(?:Target|browser|page|context).{0,30}(?:has been |was )?closed|(?:chrome not reachable)/i, "The browser was closed"],
  [/OutOfMemory|heap out of memory/i, "It ran out of memory"],
  [/ENOSPC|no space left/i, "The disk is full"],
  [/EACCES|permission denied/i, "Permission was denied by the system"],
  [/EADDRINUSE|address already in use/i, "The port was already in use"],
  [/ENOENT|no such file|FileNotFound/i, "A file is missing"],
  [/NullPointer|undefined is not|of undefined|of null|'NoneType'/i, "A value was missing"],
];

const TIMEOUT = /time(?:d\s?|-)?\s?out|TimeoutException|TimeoutError/i;
const TIMEOUT_MS = /(?:time(?:d\s?|-)?\s?out\D{0,30}|after\s+|exceeded\s+)(\d{1,7})\s*(ms|milliseconds|s\b|sec|seconds)/i;
const HTTP = /\b(?:status(?:\s?code)?|HTTP(?:\/\d(?:\.\d)?)?|response(?:\s?code)?)\b\D{0,15}\b([1-5]\d\d)\b/i;
const ERROR_TYPE = /(?<![\w$])((?:[A-Z][a-z]+){1,6}(?:Error|Exception|Failure))(?![\w$])/;
const FILE = /(?<![\w-])([\w-]{1,60}(?:\.[\w-]{1,20}){0,3}\.(?:tsx?|jsx?|mjs|cjs|py|java|kt|cs|rb|feature|groovy|scala)):(\d{1,6})\b/;
/** Text that was compared is not given, only what kind of thing it was. */
const VALUE = String.raw`(?:<|"|'|\[)?(-?\d{1,6}(?:\.\d{1,4})?|true|false|null|undefined|None)(?:>|"|'|\])?(?=[\s,.;)]|$)`;
const EXPECTED = new RegExp(String.raw`\bexpected(?:\s+(?:value|status(?:\s+code)?|string|to (?:be|equal)))?\s*[:=]?\s*${VALUE}`, "i");
const ACTUAL = new RegExp(String.raw`\b(?:received|actual|but (?:was|got|found|is))(?:\s+(?:value|string))?\s*[:=]?\s*${VALUE}`, "i");
const PYTHON = new RegExp(String.raw`^E\s+assert ${VALUE}\s+==\s+${VALUE}\s*$`, "m");
const ASSERTION = /assert|\bexpect(?:ed|ation)?\b|match failed|should (?:be|have|equal)|to(?:Be|Equal|Have|Contain|Match)/i;

/** What can be said of a text, or nothing. */
export function diagnose(raw: string): Diagnosis | undefined {
  const text = redactSecrets(raw).slice(0, 4_000);
  const python = PYTHON.exec(text);
  const status = HTTP.exec(text)?.[1];
  const time = TIMEOUT_MS.exec(text);
  const file = FILE.exec(text);
  const found: Omit<Diagnosis, "summary"> = {
    errorType: ERROR_TYPE.exec(text)?.[1],
    expected: python?.[2] ?? EXPECTED.exec(text)?.[1],
    actual: python?.[1] ?? ACTUAL.exec(text)?.[1],
    httpStatus: status ? Number(status) : undefined,
    timeoutMs: TIMEOUT.test(text) && time ? Number(time[1]) * (/^m/i.test(time[2] ?? "") ? 1 : 1_000) : undefined,
    file: file?.[1],
    line: file ? Number(file[2]) : undefined,
  };

  const said = SAYS.find(([pattern]) => pattern.test(text))?.[1];
  const compared = found.expected !== undefined || found.actual !== undefined;
  const summary = [
    said,
    TIMEOUT.test(text) ? "It took too long" : undefined,
    !said && (compared || ASSERTION.test(text)) ? "What was expected did not happen" : undefined,
    !said && !compared && found.httpStatus ? `The server answered ${found.httpStatus}` : undefined,
  ].filter(Boolean).join(". ");
  if (!summary && !found.errorType) return undefined;
  return { summary: summary || `It failed with ${found.errorType}`, ...found };
}

const COUNTS = /\b(\d{1,6}) (passed|failed|skipped|flaky|pending|passing|failing|errors?|did not run)\b/g;

/** What a line of a log says, or nothing. */
export function logEvent(line: string): string | undefined {
  const maven = /Tests run:\s*(\d{1,6}),\s*Failures:\s*(\d{1,6})(?:,\s*Errors:\s*(\d{1,6}))?(?:,\s*Skipped:\s*(\d{1,6}))?/i.exec(line);
  if (maven) return `Tests run ${maven[1]}, failures ${maven[2]}, errors ${maven[3] ?? 0}, skipped ${maven[4] ?? 0}`;
  const exit = /\bexit(?:ed)?(?: with)?(?: code)?[: ]+(-?\d{1,4})\b/i.exec(line);
  if (exit) return `The process ended with code ${exit[1]}`;
  if (/\bBUILD (?:SUCCESS|SUCCESSFUL)\b/.test(line)) return "The build finished";
  if (/\bBUILD (?:FAILURE|FAILED)\b/.test(line)) return "The build failed";
  const counts = [...line.matchAll(COUNTS)].map(([, count, what]) => `${count} ${what}`);
  if (counts.length > 0) return counts.slice(0, 6).join(", ");

  const found = diagnose(line);
  if (!found) return undefined;
  const { summary, errorType, expected, actual, httpStatus, timeoutMs, file, line: at } = found;
  return [
    summary,
    errorType && !summary.includes(errorType) ? errorType : "",
    expected === undefined ? "" : `expected ${expected}`, actual === undefined ? "" : `received ${actual}`,
    httpStatus && !summary.includes(String(httpStatus)) ? `status ${httpStatus}` : "", timeoutMs ? `${timeoutMs} ms` : "", file ? `${file}:${at}` : "",
  ].filter(Boolean).join(" · ");
}
