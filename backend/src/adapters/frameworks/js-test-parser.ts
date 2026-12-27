import type { TestCaseDescriptor } from "../../core/project/model.js";
import { lineOf, literalAt, maskSource, matchingBracket, skipSpaces } from "./playwright-test-parser.js";

/** Between the names of the groups and the one of the test. */
export const TITLE_SEPARATOR = " › ";

const CALL = /\b(describe|context|suite|it|specify|test)((?:\.(?:only|skip|concurrent|sequential|serial))*)\s*\(/g;
const GROUPS = new Set(["describe", "context", "suite"]);
const TAG = /@[A-Za-z0-9_-]+/g;

/** Labels of the `tags` (or `tag`) of an options object. */
function optionLabels(source: string, code: string, open: number, close: number): string[] {
  const key = /(?:^|[{,\s])tags?\s*:/.exec(code.slice(open, close));
  if (!key) return [];
  const start = skipSpaces(code, open + key.index + key[0].length);
  const stop = code[start] === "[" ? matchingBracket(code, start) : literalAt(source, code, start)?.end ?? start;
  const labels: string[] = [];
  for (let position = start; position <= stop; position += 1) {
    const literal = literalAt(source, code, position);
    if (!literal) continue;
    labels.push(...literal.value.split(/\s+/).filter(Boolean).map((value) => value.startsWith("@") ? value : `@${value}`));
    position = literal.end;
  }
  return labels;
}

/**
 * The tests of a `describe`/`it` file without running it, each with the names
 * of its groups. The ones made in a loop or with a computed title are not seen.
 */
export function parseJsTests(content: string, path: string): TestCaseDescriptor[] {
  const code = maskSource(content);
  const calls = [...code.matchAll(CALL)].flatMap((match) => {
    const start = match.index;
    if (start > 0 && /[.\w$]/.test(code[start - 1] ?? "")) return [];
    const open = start + match[0].length - 1;
    const title = literalAt(content, code, skipSpaces(code, open + 1));
    if (!title || title.value.includes("${")) return [];
    const labels: string[] = title.value.match(TAG) ?? [];
    const comma = skipSpaces(code, title.end + 1);
    const options = skipSpaces(code, comma + 1);
    if (code[comma] === "," && code[options] === "{") labels.push(...optionLabels(content, code, options, matchingBracket(code, options)));
    const end = matchingBracket(code, open);
    return [{ group: GROUPS.has(match[1] ?? ""), start, end: end === -1 ? code.length : end, title: title.value.replace(/\\(['"`])/g, "$1"), labels }];
  });

  return calls.filter((call) => !call.group).map((call) => {
    const around = calls.filter((group) => group.group && group.start < call.start && call.start < group.end);
    const line = lineOf(content, call.start);
    return {
      id: `${path}:${line}`,
      name: [...around, call].map((item) => item.title).join(TITLE_SEPARATOR),
      path,
      line,
      labels: [...new Set([...around, call].flatMap((item) => item.labels))],
    };
  });
}
