import {
  readFile,
} from "node:fs/promises";

import {
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";

import {
  callBlockLines,
} from "../frameworks/playwright-test-parser.js";

import {
  findFiles,
} from "../../core/inspection/file-finder.js";

export type SourceLanguage = "gherkin" | "typescript" | "javascript" | "python" | "text";

export interface ExamplesRow {
  /** Line of the row in the feature file; absent for rows read from a data file. */
  line?: number | undefined;
  values: string[];
}

export interface ExamplesTable {
  /** Line of the `Examples:` keyword. */
  line: number;
  name?: string | undefined;
  header: string[];
  rows: ExamplesRow[];
  /** `inline` rows can be chosen one by one; `file` rows come from a data file. */
  origin: "inline" | "file";
  dataFile?: string | undefined;
}

export interface TestSource {
  path: string;
  language: SourceLanguage;
  startLine: number;
  endLine: number;
  code: string;
  /** Gherkin: the feature's Background, shown before the scenario. */
  background?: { startLine: number; code: string } | undefined;
  examples: ExamplesTable[];
}

const SCENARIO_START = /^\s*(Scenario|Scenario Outline|Scenario Template|Example|Rule|Feature)\s*:/;
const BACKGROUND = /^\s*Background\s*:/;
const DATA_FILE = /read\(\s*['"](?:classpath:)?([^'"]+\.(?:csv|json))['"]\s*\)/;

function languageOf(path: string): SourceLanguage {
  switch (extname(path).toLowerCase()) {
    case ".feature": return "gherkin";
    case ".ts":
    case ".tsx":
    case ".mts":
    case ".cts": return "typescript";
    case ".js":
    case ".jsx":
    case ".mjs":
    case ".cjs": return "javascript";
    case ".py": return "python";
    default: return "text";
  }
}

function cells(line: string): string[] {
  const trimmed = line.trim();
  return trimmed.slice(1, trimmed.endsWith("|") ? -1 : undefined).split("|").map((cell) => cell.trim());
}

/** Minimal CSV: commas, double quotes with "" escapes, first row is the header. */
export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index] as string;

    if (quoted) {
      if (char === "\"" && content[index + 1] === "\"") {
        cell += "\"";
        index += 1;
      } else if (char === "\"") {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === "\"") {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && content[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row.map((value) => value.trim()));
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row.map((value) => value.trim()));
  return rows;
}

async function readDataFile(projectRoot: string, reference: string): Promise<{ path: string; rows: string[][] } | undefined> {
  const candidates = await findFiles(projectRoot, (path) => path.replaceAll("\\", "/").endsWith(`/${reference}`));
  const file = candidates[0];

  if (!file || !file.toLowerCase().endsWith(".csv")) {
    return undefined;
  }

  return { path: relative(projectRoot, file), rows: parseCsv(await readFile(file, "utf8")) };
}

async function gherkinSource(projectRoot: string, path: string, lines: string[], line: number): Promise<Omit<TestSource, "path" | "language">> {
  // Tags and comments right above the scenario belong to it.
  let start = line;
  while (start > 1 && /^\s*(@|#)/.test(lines[start - 2] ?? "")) start -= 1;

  let end = line;
  for (let index = line; index < lines.length; index += 1) {
    if (SCENARIO_START.test(lines[index] ?? "")) break;
    end = index + 1;
  }
  // Leave the next scenario's tags and trailing blank lines out.
  while (end > line && /^\s*(@.*)?$/.test(lines[end - 1] ?? "")) end -= 1;

  const examples: ExamplesTable[] = [];

  for (let index = line; index < end; index += 1) {
    const match = /^\s*(?:Examples|Scenarios)\s*:\s*(.*)$/.exec(lines[index] ?? "");
    if (!match) continue;

    const tableLines: { line: number; values: string[] }[] = [];
    let cursor = index + 1;
    while (cursor < end && /^\s*(\||#|$)/.test(lines[cursor] ?? "")) {
      if (/^\s*\|/.test(lines[cursor] ?? "")) tableLines.push({ line: cursor + 1, values: cells(lines[cursor] ?? "") });
      cursor += 1;
    }

    const [first, ...rest] = tableLines;
    const reference = first && first.values.length === 1 ? DATA_FILE.exec(first.values[0] ?? "")?.[1] : undefined;

    if (reference) {
      const data = await readDataFile(projectRoot, reference);
      const [header = [], ...rows] = data?.rows ?? [];
      examples.push({ line: index + 1, name: match[1] || undefined, header, rows: rows.map((values) => ({ values })), origin: "file", dataFile: data?.path ?? reference });
    } else if (first) {
      examples.push({ line: index + 1, name: match[1] || undefined, header: first.values, rows: rest.map((row) => ({ line: row.line, values: row.values })), origin: "inline" });
    }
  }

  const backgroundIndex = lines.findIndex((text, index) => index < start - 1 && BACKGROUND.test(text));
  let background: TestSource["background"];

  if (backgroundIndex !== -1) {
    let backgroundEnd = backgroundIndex + 1;
    while (backgroundEnd < lines.length && !SCENARIO_START.test(lines[backgroundEnd] ?? "") && !/^\s*@/.test(lines[backgroundEnd] ?? "")) backgroundEnd += 1;
    while (backgroundEnd > backgroundIndex + 1 && (lines[backgroundEnd - 1] ?? "").trim() === "") backgroundEnd -= 1;
    background = { startLine: backgroundIndex + 1, code: lines.slice(backgroundIndex, backgroundEnd).join("\n") };
  }

  return { startLine: start, endLine: end, code: lines.slice(start - 1, end).join("\n"), background, examples };
}

function pythonSource(lines: string[], line: number): Omit<TestSource, "path" | "language"> {
  let start = line;
  while (start > 1 && /^\s*@/.test(lines[start - 2] ?? "")) start -= 1;

  const indent = (lines[line - 1] ?? "").length - (lines[line - 1] ?? "").trimStart().length;
  let end = line;
  for (let index = line; index < lines.length; index += 1) {
    const text = lines[index] ?? "";
    if (text.trim() !== "" && text.length - text.trimStart().length <= indent) break;
    if (text.trim() !== "") end = index + 1;
  }

  return { startLine: start, endLine: end, code: lines.slice(start - 1, end).join("\n"), examples: [] };
}

/**
 * The source of one catalog test, read from the project: the Gherkin
 * scenario (with its Background and Examples), the `test(...)` call or the
 * pytest function. Paths outside the project are refused.
 */
export async function readTestSource(
  projectRoot: string,
  test: { path: string; line?: number | undefined },
): Promise<TestSource> {

  const root = resolve(projectRoot);
  const file = resolve(root, test.path);
  const inside = relative(root, file);

  if (inside.startsWith("..") || isAbsolute(inside)) {
    throw new Error("The test file is outside the project.");
  }

  const content = (await readFile(join(file), "utf8")).replace(/\r\n/g, "\n");
  const lines = content.split("\n");
  const language = languageOf(test.path);
  const line = Math.min(Math.max(1, test.line ?? 1), lines.length);

  if (test.line === undefined) {
    return { path: test.path, language, startLine: 1, endLine: lines.length, code: content, examples: [] };
  }

  if (language === "gherkin") {
    return { path: test.path, language, ...(await gherkinSource(root, test.path, lines, line)) };
  }

  if (language === "python") {
    return { path: test.path, language, ...pythonSource(lines, line) };
  }

  if (language === "typescript" || language === "javascript") {
    const block = callBlockLines(content, line);
    if (block) {
      return { path: test.path, language, ...block, code: lines.slice(block.startLine - 1, block.endLine).join("\n"), examples: [] };
    }
  }

  const startLine = Math.max(1, line - 2);
  const endLine = Math.min(lines.length, line + 30);
  return { path: test.path, language, startLine, endLine, code: lines.slice(startLine - 1, endLine).join("\n"), examples: [] };
}
