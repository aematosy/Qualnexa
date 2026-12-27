import type {
  TestCaseDescriptor,
} from "../../core/project/model.js";

/**
 * Calls that declare a test or a group, with their position in the masked
 * source. `test.step`, hooks and `test.describe.configure` do not match.
 */
const CALL =
  /\btest(\.(?:only|skip|fixme|fail)|\.describe(?:\.(?:only|skip|fixme|serial|parallel))?)?\s*\(/g;

const TITLE_TAG = /@[A-Za-z0-9_-]+/g;

const QUOTES = new Set(["'", "\"", "`"]);

interface Call {
  kind: "test" | "describe";
  start: number;
  /** Index of the call's closing parenthesis (end of the source if unbalanced). */
  end: number;
  title: string;
  labels: string[];
}

/**
 * Same length as `source`: comments become spaces and the contents of string
 * and template literals become `x`, keeping quotes and line breaks. Brackets
 * and keywords in the result are real code.
 */
export function maskSource(
  source: string,
): string {

  const out = source.split("");
  let index = 0;

  const blank = (from: number, to: number, fill: string) => {
    for (let position = from; position < to; position += 1) {
      if (out[position] !== "\n" && out[position] !== "\r") {
        out[position] = fill;
      }
    }
  };

  while (index < source.length) {
    const char = source[index] as string;
    const next = source[index + 1];

    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      const stop = end === -1 ? source.length : end;
      blank(index, stop, " ");
      index = stop;
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? source.length : end + 2;
      blank(index, stop, " ");
      index = stop;
    } else if (QUOTES.has(char)) {
      let position = index + 1;

      while (position < source.length && source[position] !== char) {
        if (source[position] === "\\") {
          position += 1;
        } else if (char !== "`" && source[position] === "\n") {
          break;
        }
        position += 1;
      }

      blank(index + 1, Math.min(position, source.length), "x");
      index = position + 1;
    } else {
      index += 1;
    }
  }

  return out.join("");
}

export function skipSpaces(
  code: string,
  from: number,
): number {

  let position = from;

  while (position < code.length && /\s/.test(code[position] as string)) {
    position += 1;
  }

  return position;
}

/** Index of the bracket that closes the one at `open`, or -1. */
export function matchingBracket(
  code: string,
  open: number,
): number {

  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const stack: string[] = [];

  for (let position = open; position < code.length; position += 1) {
    const char = code[position] as string;

    if (pairs[char]) {
      stack.push(pairs[char] as string);
    } else if (char === stack[stack.length - 1]) {
      stack.pop();

      if (stack.length === 0) {
        return position;
      }
    }
  }

  return -1;
}

/** The string literal starting at `position` (a quote in the masked code). */
export function literalAt(
  source: string,
  code: string,
  position: number,
): { value: string; end: number } | undefined {

  const quote = code[position];

  if (!quote || !QUOTES.has(quote)) {
    return undefined;
  }

  const end = code.indexOf(quote, position + 1);

  if (end === -1) {
    return undefined;
  }

  return {
    value: source.slice(position + 1, end),
    end,
  };
}

/** Labels of the `tag` property of an options object `{ ... }`. */
function tagOption(
  source: string,
  code: string,
  open: number,
  close: number,
): string[] {

  const body = code.slice(open, close);
  const key = /(?:^|[{,\s])tag\s*:/.exec(body);

  if (!key) {
    return [];
  }

  let position = skipSpaces(code, open + key.index + key[0].length);
  let stop = position;

  if (code[position] === "[") {
    stop = matchingBracket(code, position);
  } else {
    stop = literalAt(source, code, position)?.end ?? position;
  }

  const labels: string[] = [];

  while (position <= stop && position !== -1) {
    const literal = literalAt(source, code, position);

    if (literal) {
      const value = literal.value.trim();

      if (value) {
        labels.push(value.startsWith("@") ? value : `@${value}`);
      }

      position = literal.end + 1;
    } else {
      position += 1;
    }
  }

  return labels;
}

function findCalls(
  source: string,
  code: string,
): Call[] {

  const calls: Call[] = [];

  for (const match of code.matchAll(CALL)) {
    const start = match.index ?? 0;

    // `page.test(`, `mytest(` and the like are not Playwright's `test`.
    if (start > 0 && /[.\w$]/.test(code[start - 1] as string)) {
      continue;
    }

    const open = start + match[0].length - 1;
    const titlePosition = skipSpaces(code, open + 1);
    const title = literalAt(source, code, titlePosition);

    // Without a literal title it is an annotation (`test.skip()` inside a
    // test) or a call we cannot read.
    if (!title) {
      continue;
    }

    const labels = [
      ...title.value.matchAll(TITLE_TAG),
    ].map((tag) => tag[0]);

    let position = skipSpaces(code, title.end + 1);

    if (code[position] === ",") {
      position = skipSpaces(code, position + 1);

      if (code[position] === "{") {
        const close = matchingBracket(code, position);

        if (close !== -1) {
          labels.push(...tagOption(source, code, position, close));
        }
      }
    }

    const end = matchingBracket(code, open);

    calls.push({
      kind: match[1]?.startsWith(".describe") ? "describe" : "test",
      start,
      end: end === -1 ? code.length : end,
      title: title.value,
      labels,
    });
  }

  return calls;
}

export function lineOf(
  source: string,
  index: number,
): number {

  let line = 1;

  for (let position = 0; position < index; position += 1) {
    if (source[position] === "\n") {
      line += 1;
    }
  }

  return line;
}

/**
 * Finds the tests of a Playwright spec without running Playwright: calls to
 * `test`, `test.only|skip|fixme|fail` with a literal title, identified by
 * `path:line`. Labels (`@tag`) come from the title, the `tag` option and the
 * enclosing `test.describe` blocks. Comments are ignored; tests generated in
 * loops or declared through a renamed `test` are out of reach.
 */
export function parsePlaywrightFile(
  content: string,
  relativePath: string,
): TestCaseDescriptor[] {

  const code = maskSource(content);
  const calls = findCalls(content, code);
  const describes = calls.filter((call) => call.kind === "describe");

  return calls
    .filter((call) => call.kind === "test")
    .map((call) => {
      const inherited = describes
        .filter((group) => group.start < call.start && call.start < group.end)
        .flatMap((group) => group.labels);

      const line = lineOf(content, call.start);

      return {
        id: `${relativePath}:${line}`,
        name: call.title,
        path: relativePath,
        line,
        labels: [...new Set([...call.labels, ...inherited])],
      };
    });
}

/**
 * Lines (1-based, inclusive) of the call that starts on `line`, e.g. a
 * `test(...)` block, ignoring brackets inside strings and comments.
 */
export function callBlockLines(
  content: string,
  line: number,
): { startLine: number; endLine: number } | undefined {

  const code = maskSource(content);
  const lines = content.split("\n");
  const offset = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
  const open = code.indexOf("(", offset);

  if (open === -1 || lineOf(content, open) !== line) {
    return undefined;
  }

  const close = matchingBracket(code, open);

  return {
    startLine: line,
    endLine: close === -1 ? lines.length : lineOf(content, close),
  };
}

/** Lines of a method that is declared on `line`, with the annotations above it. */
export function braceBlockLines(
  content: string,
  line: number,
): { startLine: number; endLine: number } | undefined {

  const code = maskSource(content);
  const lines = content.split("\n");
  const offset = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
  const open = code.indexOf("{", offset);
  const close = open === -1 ? -1 : matchingBracket(code, open);
  if (close === -1) {
    return undefined;
  }

  let startLine = line;
  while (startLine > 1 && /^\s*@/.test(lines[startLine - 2] ?? "")) {
    startLine -= 1;
  }
  return { startLine, endLine: lineOf(content, close) };
}
