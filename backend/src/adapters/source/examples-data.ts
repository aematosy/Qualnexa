import {
  createHash,
} from "node:crypto";

import {
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";

import ExcelJS from "exceljs";

/** Content hash used to detect edits made outside Qualnexa between a read and a save. */
export function contentVersion(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

export const MAX_EXAMPLE_ROWS = 2000;

// --- Gherkin tables ----------------------------------------------------------

/** Cells of a Gherkin table row, honouring `\|`, `\\` and `\n` escapes. */
export function gherkinCells(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.slice(1, trimmed.endsWith("|") && !trimmed.endsWith("\\|") ? -1 : undefined);
  const cells: string[] = [];
  let cell = "";

  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index] as string;

    if (char === "\\" && index + 1 < inner.length) {
      const next = inner[index + 1] as string;
      cell += next === "n" ? "\n" : next;
      index += 1;
    } else if (char === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += char;
    }
  }

  cells.push(cell.trim());
  return cells;
}

function escapeGherkinCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "\\n");
}

/** Aligned Gherkin table lines with the given indentation. */
export function formatGherkinTable(indent: string, rows: string[][]): string[] {
  const escaped = rows.map((row) => row.map(escapeGherkinCell));
  const widths = escaped[0]?.map((_, column) => Math.max(...escaped.map((row) => (row[column] ?? "").length))) ?? [];

  return escaped.map((row) => `${indent}| ${row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(" | ")} |`);
}

/**
 * Rewrites the inline table that follows the `Examples:` keyword on line
 * `examplesLine` (1-based) of a feature file. Other lines are untouched and
 * the file keeps its line endings.
 */
export function rewriteInlineExamples(
  content: string,
  examplesLine: number,
  header: string[],
  rows: string[][],
): string {

  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);

  if (!/^\s*(?:Examples|Scenarios)\s*:/.test(lines[examplesLine - 1] ?? "")) {
    throw new Error(`Line ${examplesLine} is not an Examples keyword.`);
  }

  let first = -1;
  let last = -1;

  for (let index = examplesLine; index < lines.length; index += 1) {
    const text = lines[index] ?? "";

    if (/^\s*\|/.test(text)) {
      if (first === -1) first = index;
      last = index;
    } else if (!/^\s*(#.*)?$/.test(text)) {
      break;
    } else if (first !== -1 && text.trim() !== "" ) {
      // A comment inside the table would be lost by the rewrite.
      throw new Error("The Examples table contains comments; edit it in the feature file.");
    }
  }

  if (first === -1) {
    throw new Error("The Examples keyword has no inline table.");
  }

  const indent = /^\s*/.exec(lines[first] ?? "")?.[0] ?? "";
  const table = formatGherkinTable(indent, [header, ...rows]);

  return [...lines.slice(0, first), ...table, ...lines.slice(last + 1)].join(newline);
}

// --- CSV ---------------------------------------------------------------------------

/** `;` when the header uses it and has no commas, otherwise `,`. */
export function csvDelimiter(content: string): "," | ";" {
  const header = content.split(/\r?\n/, 1)[0] ?? "";
  return header.includes(";") && !header.includes(",") ? ";" : ",";
}

/** CSV with quotes (`""` escapes); blank lines are skipped. */
export function parseCsv(content: string, delimiter = csvDelimiter(content)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const text = content.replace(/^﻿/, "");

  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim() !== "")) rows.push(row.map((value) => value.trim()));
    row = [];
    cell = "";
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;

    if (quoted) {
      if (char === "\"" && text[index + 1] === "\"") {
        cell += "\"";
        index += 1;
      } else if (char === "\"") {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === "\"") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      endRow();
    } else {
      cell += char;
    }
  }

  endRow();
  return rows;
}

/** CSV text in the style of `original` (delimiter, line endings, BOM, final newline). */
export function formatCsv(rows: string[][], original: string): string {
  const delimiter = csvDelimiter(original);
  const newline = original.includes("\r\n") ? "\r\n" : "\n";
  const quote = (value: string) =>
    value.includes(delimiter) || value.includes("\"") || /[\r\n]/.test(value) || value !== value.trim()
      ? `"${value.replace(/"/g, "\"\"")}"`
      : value;

  const body = rows.map((row) => row.map(quote).join(delimiter)).join(newline);
  const bom = original.startsWith("﻿") ? "﻿" : "";
  return `${bom}${body}${/\r?\n$/.test(original) || original === "" ? newline : ""}`;
}

// --- Excel ---------------------------------------------------------------------------

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("result" in value && value.result !== undefined) return cellText(value.result as ExcelJS.CellValue);
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("");
    if ("hyperlink" in value && typeof value.hyperlink === "string") return value.hyperlink;
    return "";
  }
  return String(value);
}

/** Rows of the first worksheet (header first), as text. */
export async function readExcelRows(file: string): Promise<{ sheet: string; rows: string[][] }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.worksheets[0];

  if (!sheet) {
    return { sheet: "", rows: [] };
  }

  const width = sheet.getRow(1).cellCount;
  const rows: string[][] = [];

  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = Array.from({ length: width }, (_, index) => cellText(row.getCell(index + 1).value).trim());
    if (values.some((value) => value !== "")) rows.push(values);
  });

  return { sheet: sheet.name, rows };
}

/**
 * Replaces the data rows of the first worksheet, keeping its header row,
 * its other sheets and the workbook's styles. Numbers stay numbers.
 */
export async function writeExcelRows(file: string, rows: string[][]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.worksheets[0];

  if (!sheet) {
    throw new Error("The workbook has no worksheet.");
  }

  if (sheet.rowCount > 1) {
    sheet.spliceRows(2, sheet.rowCount - 1);
  }

  for (const row of rows) {
    sheet.addRow(row.map((value) => (/^-?\d+(?:\.\d+)?$/.test(value) && !/^0\d/.test(value) ? Number(value) : value)));
  }

  const temporary = `${file}.qualnexa-${process.pid}.tmp`;
  await workbook.xlsx.writeFile(temporary);
  await rename(temporary, file);
}

// --- Shared -----------------------------------------------------------------------------

/** Writes through a temporary file so a failure never leaves a half-written file. */
export async function writeTextAtomically(file: string, content: string): Promise<void> {
  const temporary = `${file}.qualnexa-${process.pid}.tmp`;
  await writeFile(temporary, content, "utf8");
  await rename(temporary, file);
}

export async function fileVersion(file: string): Promise<string> {
  return contentVersion(await readFile(file));
}

/** Same width as the header, no fully empty rows, within the size limit. */
export function validateRows(header: string[], rows: string[][]): string | undefined {
  if (rows.length > MAX_EXAMPLE_ROWS) {
    return `At most ${MAX_EXAMPLE_ROWS} rows can be saved.`;
  }

  const wrong = rows.findIndex((row) => row.length !== header.length);

  if (wrong !== -1) {
    return `Row ${wrong + 1} has ${rows[wrong]?.length} values; the header has ${header.length}.`;
  }

  if (rows.some((row) => row.every((value) => value.trim() === ""))) {
    return "Empty rows cannot be saved; delete them instead.";
  }

  return undefined;
}
