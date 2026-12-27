import {
  isHosted,
} from "../../config/hosted.js";

import {
  projectPath,
} from "../../core/inspection/file-utils.js";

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
  braceBlockLines,
  callBlockLines,
} from "../frameworks/playwright-test-parser.js";

import {
  contentVersion,
  fileVersion,
  formatCsv,
  gherkinCells,
  parseCsv,
  readExcelRows,
  rewriteInlineExamples,
  validateRows,
  writeExcelRows,
  writeTextAtomically,
} from "./examples-data.js";

export {
  parseCsv,
} from "./examples-data.js";

import {
  findFiles,
} from "../../core/inspection/file-finder.js";

export type SourceLanguage = "gherkin" | "typescript" | "javascript" | "python" | "java" | "text";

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
  /** Data file relative to the project (CSV or Excel), when `origin` is `file`. */
  dataFile?: string | undefined;
  dataFormat?: "csv" | "xlsx" | undefined;
  sheet?: string | undefined;
  /** Version of the file that holds these rows, required to save them. */
  version: string;
  editable: boolean;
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
const DATA_FILE = /read\(\s*['"](?:classpath:|this:)?([^'"]+\.(?:csv|xlsx))['"]\s*\)/i;

function languageOf(path: string): SourceLanguage {
  switch (extname(path).toLowerCase()) {
    case ".feature": return "gherkin";
    case ".java":
    case ".kt": return "java";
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

/** The data file a `read('…')` points at, searched under the project. */
async function findDataFile(projectRoot: string, reference: string): Promise<string | undefined> {
  const normalized = reference.replace(/^\.?\//, "");
  const candidates = await findFiles(projectRoot, (path) => path.replaceAll("\\", "/").endsWith(`/${normalized}`));
  return candidates.sort((left, right) => left.length - right.length)[0];
}

async function readDataFile(file: string): Promise<{ rows: string[][]; format: "csv" | "xlsx"; sheet?: string | undefined; version: string }> {
  if (file.toLowerCase().endsWith(".xlsx")) {
    const excel = await readExcelRows(file);
    return { rows: excel.rows, format: "xlsx", sheet: excel.sheet, version: await fileVersion(file) };
  }

  const content = await readFile(file, "utf8");
  return { rows: parseCsv(content), format: "csv", version: contentVersion(content) };
}

async function gherkinSource(projectRoot: string, lines: string[], line: number, fileVersionValue: string): Promise<Omit<TestSource, "path" | "language">> {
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
      if (/^\s*\|/.test(lines[cursor] ?? "")) tableLines.push({ line: cursor + 1, values: gherkinCells(lines[cursor] ?? "") });
      cursor += 1;
    }

    const [first, ...rest] = tableLines;
    const reference = first && first.values.length === 1 ? DATA_FILE.exec(first.values[0] ?? "")?.[1] : undefined;

    const hasComments = tableLines.length > 0 && lines.slice((first?.line ?? 1) - 1, tableLines.at(-1)?.line).some((text) => /^\s*#/.test(text));

    if (reference) {
      const file = await findDataFile(projectRoot, reference);
      const data = file ? await readDataFile(file).catch(() => undefined) : undefined;
      const [header = [], ...rows] = data?.rows ?? [];
      examples.push({
        line: index + 1, name: match[1] || undefined, header, rows: rows.map((values) => ({ values })), origin: "file",
        dataFile: file ? projectPath(projectRoot, file) : reference, dataFormat: data?.format, sheet: data?.sheet,
        version: data?.version ?? "", editable: Boolean(data) && header.length > 0,
      });
    } else if (first) {
      examples.push({
        line: index + 1, name: match[1] || undefined, header: first.values, rows: rest.map((row) => ({ line: row.line, values: row.values })),
        origin: "inline", version: fileVersionValue, editable: !hasComments,
      });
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

  // Whoever asks (a route, an AI agent): a published Qualnexa reads no projects.
  if (isHosted()) throw new Error("A published Qualnexa does not read project files.");

  const root = resolve(projectRoot);
  const file = resolve(root, test.path);
  const inside = relative(root, file);

  if (inside.startsWith("..") || isAbsolute(inside)) {
    throw new Error("The test file is outside the project.");
  }

  const raw = await readFile(join(file), "utf8");
  const content = raw.replace(/\r\n/g, "\n");
  const lines = content.split("\n");
  const language = languageOf(test.path);
  const line = Math.min(Math.max(1, test.line ?? 1), lines.length);

  if (test.line === undefined) {
    return { path: test.path, language, startLine: 1, endLine: lines.length, code: content, examples: [] };
  }

  if (language === "gherkin") {
    return { path: test.path, language, ...(await gherkinSource(root, lines, line, contentVersion(raw))) };
  }

  if (language === "python") {
    return { path: test.path, language, ...pythonSource(lines, line) };
  }

  if (language === "java") {
    const block = braceBlockLines(content, line);
    if (block) return { path: test.path, language, ...block, code: lines.slice(block.startLine - 1, block.endLine).join("\n"), examples: [] };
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

export class ExamplesConflictError extends Error {}
export class ExamplesValidationError extends Error {}

/**
 * Saves the rows of one Examples table: inline tables are rewritten in the
 * feature file; tables read from a CSV or Excel file are written to that
 * file. The header cannot change (the scenario's <parameters> use it).
 * `version` must match the file as it is now, or nothing is written.
 */
export async function saveExamples(
  projectRoot: string,
  test: { path: string; line?: number | undefined },
  request: { examplesLine: number; version: string; rows: string[][] },
): Promise<{ origin: "inline" | "file"; file: string }> {

  const source = await readTestSource(projectRoot, test);
  const table = source.examples.find((candidate) => candidate.line === request.examplesLine);

  if (!table) {
    throw new ExamplesValidationError(`No Examples table on line ${request.examplesLine}.`);
  }

  if (!table.editable) {
    throw new ExamplesValidationError("These Examples cannot be edited from Qualnexa.");
  }

  const rows = request.rows.map((row) => row.map((value) => String(value)));
  const invalid = validateRows(table.header, rows);

  if (invalid) {
    throw new ExamplesValidationError(invalid);
  }

  if (table.version !== request.version) {
    throw new ExamplesConflictError("The data changed since it was opened. Reload it and apply your edits again.");
  }

  const root = resolve(projectRoot);

  if (table.origin === "inline") {
    const file = resolve(root, test.path);
    const content = await readFile(file, "utf8");
    await writeTextAtomically(file, rewriteInlineExamples(content, table.line, table.header, rows));
    return { origin: "inline", file: test.path };
  }

  const file = resolve(root, table.dataFile ?? "");
  const inside = relative(root, file);

  if (inside.startsWith("..") || isAbsolute(inside)) {
    throw new ExamplesValidationError("The data file is outside the project.");
  }

  if (table.dataFormat === "xlsx") {
    await writeExcelRows(file, rows);
  } else {
    const original = await readFile(file, "utf8");
    await writeTextAtomically(file, formatCsv([table.header, ...rows], original));
  }

  return { origin: "file", file: inside };
}
