import type { TestCaseDescriptor } from "../../core/project/model.js";
import { lineOf, maskSource, matchingBracket, skipSpaces } from "./playwright-test-parser.js";

interface Annotation {
  name: string;
  /** What is between its brackets, as written. */
  value: string;
}

const TESTS = new Set(["Test", "ParameterizedTest", "RepeatedTest", "TestFactory", "TestTemplate"]);
const strings = (value: string) => [...value.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => (match[1] ?? "").replace(/\\(["\\])/g, "$1"));

function labelsOf(annotations: Annotation[]): string[] {
  return annotations.flatMap(({ name, value }) => {
    if (name === "Tag" || name === "Tags") return strings(value);
    if (name === "Category") return [...value.matchAll(/(\w+)(?:\.class|::class)/g)].map((match) => match[1] ?? "");
    const groups = name === "Test" ? /\bgroups\s*=\s*(\{[^}]*\}|\[[^\]]*\]|"[^"]*")/.exec(value)?.[1] : undefined;
    return groups ? strings(groups) : [];
  }).map((label) => `@${label.replace(/^@/, "")}`);
}

/**
 * The tests of a Java or Kotlin class (JUnit 4, JUnit 5 and TestNG) without
 * compiling it. The id ends in the class, when it is inside another one, and
 * the method: `src/test/java/LoginTest.java#Errors$wrongPassword`.
 */
export function parseJavaTests(content: string, path: string): TestCaseDescriptor[] {
  // Three quotes are a text, and not an empty one followed by another.
  const source = content.replace(/"""[\s\S]*?"""/g, (text) => `"${text.slice(1, -1).replace(/["\\]/g, "'").replace(/\r?\n/g, (end) => " ".repeat(end.length))}"`);
  const code = maskSource(source);
  const classes: { name: string; start: number; end: number; labels: string[]; abstract: boolean }[] = [];
  const tests: TestCaseDescriptor[] = [];
  const names = new Set<string>();

  const pattern = /@(?!interface\b)[\w.]+|\b(?:class|record|object)\s+(\w+)/g;
  for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
    let position = match.index;
    const annotations: Annotation[] = [];
    while (code[position] === "@") {
      const name = /^@[\w.]+/.exec(code.slice(position, position + 200))?.[0] ?? "@";
      position += name.length;
      let value = "";
      const open = skipSpaces(code, position);
      if (code[open] === "(") {
        const close = matchingBracket(code, open);
        if (close === -1) break;
        value = source.slice(open + 1, close);
        position = close + 1;
      }
      annotations.push({ name: name.slice(name.lastIndexOf(".") + 1).replace("@", ""), value });
      position = skipSpaces(code, position);
    }

    const rest = code.slice(position, position + 1_000);
    const declared = /^(?:(?:public|protected|private|internal|abstract|static|final|sealed|open|inner|data)\s+)*(?:class|record|object)\s+(\w+)/.exec(rest);
    if (declared) {
      const open = code.indexOf("{", position + declared[0].length);
      const end = open === -1 ? code.length : matchingBracket(code, open);
      const before = code.slice(Math.max(0, match.index - 60), match.index).split(/[;{}]/).at(-1) ?? "";
      classes.push({ name: declared[1] ?? "", start: match.index, end: end === -1 ? code.length : end, labels: labelsOf(annotations), abstract: /\babstract\b/.test(before + declared[0]) });
      pattern.lastIndex = position + declared[0].length;
      continue;
    }
    if (annotations.length === 0) continue;
    pattern.lastIndex = Math.max(position, match.index + 1);
    if (!annotations.some(({ name }) => TESTS.has(name))) continue;

    const method = /^[^;{}(]*?(?:\b(\w+)|`([^`]*)`)\s*\(/.exec(rest);
    // Kotlin allows names with spaces between backquotes.
    const quoted = method?.[2] === undefined ? undefined : source.slice(position + method[0].indexOf("`") + 1, position + method[0].lastIndexOf("`"));
    const name = quoted ?? method?.[1];
    const around = classes.filter((item) => item.start < match.index && match.index < item.end);
    if (!method || !name || around.length === 0 || around.at(-1)?.abstract) continue;

    const nested = around.slice(1).map((item) => `${item.name}$`).join("");
    const id = `${path}#${nested}${name}`;
    // Several with the same name and other parameters run together.
    if (names.has(id)) continue;
    names.add(id);
    const title = annotations.find((item) => item.name === "DisplayName")?.value;
    tests.push({
      id,
      name: (title && strings(title)[0]) || `${nested.replaceAll("$", " › ")}${name}`,
      path,
      line: lineOf(content, position),
      labels: [...new Set([...around.flatMap((item) => item.labels), ...labelsOf(annotations)])],
    });
  }
  return tests;
}

/** `com.example.LoginTest`, from its folder: the name of the class is the one of its file. */
export function classOfPath(path: string): string {
  return path.replace(/\.(java|kt|groovy)$/, "").replace(/^.*?(?:^|\/)src\/[^/]+\/(?:java|kotlin|groovy)\//, "").replaceAll("/", ".");
}
