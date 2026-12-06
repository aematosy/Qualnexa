import assert from "node:assert/strict";

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  dirname,
  join,
} from "node:path";

import {
  after,
  test,
} from "node:test";

import ExcelJS from "exceljs";

import {
  formatCsv,
  gherkinCells,
  parseCsv,
  readExcelRows,
  rewriteInlineExamples,
} from "./examples-data.js";

import {
  ExamplesConflictError,
  ExamplesValidationError,
  readTestSource,
  saveExamples,
} from "./test-source-reader.js";

const root = mkdtempSync(join(tmpdir(), "qualnexa-examples-"));
after(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, content: string | Buffer): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

test("Gherkin cells honour escapes and tables are rewritten aligned, keeping CRLF", () => {
  assert.deepEqual(gherkinCells("  | a\\|b | c\\\\d | e |"), ["a|b", "c\\d", "e"]);

  const feature = ["Feature: F", "  Scenario Outline: S", "    * print '<a>'", "    Examples:", "      | a | b |", "      | 1 | 2 |", "", "  Scenario: Next"].join("\r\n");
  const updated = rewriteInlineExamples(feature, 4, ["a", "b"], [["10", "x|y"], ["3", "z"]]);
  assert.equal(updated, ["Feature: F", "  Scenario Outline: S", "    * print '<a>'", "    Examples:", "      | a  | b    |", "      | 10 | x\\|y |", "      | 3  | z    |", "", "  Scenario: Next"].join("\r\n"));
  assert.throws(() => rewriteInlineExamples(feature, 3, ["a"], []), /not an Examples keyword/);
});

test("CSV keeps delimiter, quoting, BOM and final newline", () => {
  const original = "﻿name;city\r\nAna;\"Lima; Perú\"\r\n";
  const rows = parseCsv(original);
  assert.deepEqual(rows, [["name", "city"], ["Ana", "Lima; Perú"]]);
  assert.equal(formatCsv([...rows, ["Luis", "Cusco"]], original), "﻿name;city\r\nAna;\"Lima; Perú\"\r\nLuis;Cusco\r\n");
});

test("inline Examples are saved in the feature file; stale versions are refused", async () => {
  write("features/login.feature", "Feature: Login\n  Scenario Outline: Entrar\n    When uso \"<email>\"\n    Examples:\n      | email |\n      | a@x.com |\n");
  const before = await readTestSource(root, { path: "features/login.feature", line: 2 });
  const table = before.examples[0];
  assert.ok(table);

  await saveExamples(root, { path: "features/login.feature", line: 2 }, { examplesLine: table.line, version: table.version, rows: [["a@x.com"], ["b@y.com"]] });
  const after = await readTestSource(root, { path: "features/login.feature", line: 2 });
  assert.deepEqual(after.examples[0]?.rows, [{ line: 6, values: ["a@x.com"] }, { line: 7, values: ["b@y.com"] }]);

  await assert.rejects(
    saveExamples(root, { path: "features/login.feature", line: 2 }, { examplesLine: 4, version: table.version, rows: [["c@z.com"]] }),
    ExamplesConflictError,
  );
  await assert.rejects(
    saveExamples(root, { path: "features/login.feature", line: 2 }, { examplesLine: 4, version: after.examples[0]?.version ?? "", rows: [["a", "extra"]] }),
    ExamplesValidationError,
  );
});

test("CSV and Excel data files are edited in place", async () => {
  write("features/csv.feature", "Feature: CSV\n  Scenario Outline: Desde CSV\n    * print '<a>'\n    Examples:\n      | read('classpath:data/rows.csv') |\n");
  write("data/rows.csv", "a,b\n1,x\n");
  const csv = (await readTestSource(root, { path: "features/csv.feature", line: 2 })).examples[0];
  assert.ok(csv);
  await saveExamples(root, { path: "features/csv.feature", line: 2 }, { examplesLine: csv.line, version: csv.version, rows: [["1", "x"], ["2", "y, z"]] });
  assert.equal(readFileSync(join(root, "data/rows.csv"), "utf8"), "a,b\n1,x\n2,\"y, z\"\n");

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Users");
  sheet.addRow(["user", "age"]);
  sheet.addRow(["ana", 30]);
  workbook.addWorksheet("Notes").addRow(["keep me"]);
  write("data/users.xlsx", Buffer.from(await workbook.xlsx.writeBuffer()));
  write("features/excel.feature", "Feature: Excel\n  Scenario Outline: Desde Excel\n    * print '<user>'\n    Examples:\n      | read('classpath:data/users.xlsx') |\n");

  const excel = (await readTestSource(root, { path: "features/excel.feature", line: 2 })).examples[0];
  assert.deepEqual([excel?.dataFormat, excel?.sheet, excel?.header, excel?.rows.map((row) => row.values)], ["xlsx", "Users", ["user", "age"], [["ana", "30"]]]);
  await saveExamples(root, { path: "features/excel.feature", line: 2 }, { examplesLine: 4, version: excel?.version ?? "", rows: [["ana", "31"], ["luis", "25"]] });

  assert.deepEqual((await readExcelRows(join(root, "data/users.xlsx"))).rows, [["user", "age"], ["ana", "31"], ["luis", "25"]]);
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.readFile(join(root, "data/users.xlsx"));
  assert.deepEqual([reopened.worksheets.map((item) => item.name), reopened.getWorksheet("Users")?.getCell("B2").value], [["Users", "Notes"], 31]);
});
