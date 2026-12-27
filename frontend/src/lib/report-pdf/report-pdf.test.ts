import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiAnalysis, TriageResult } from "../../types/ai.ts";
import type { ExecutionJob } from "../../types/execution-job.ts";
import { dayColumns, donut } from "./charts.ts";
import { fileNameOf, reportDocument, type PdfReport } from "./document.ts";
import { fillsLines, fontRuns, rich } from "./text.ts";

const result: TriageResult = {
  summary: "El login falló porque falta `CYPRESS_LOGIN_EMAIL`.", risk: "HIGH", nextSteps: [],
  findings: [{ test: "inicia sesión", catalogTestId: "login.cy.ts:3", verdict: "ENVIRONMENT", confidence: 0.9, rootCause: "Falta el valor.", evidence: ["is not defined"], suggestedFix: "Añádelo.", owner: "QA" }],
};
const report: PdfReport = {
  kind: "triage", address: "https://example.test/#/reports/1", history: [{ outcome: "PASS", at: "2026-12-26T15:00:00Z" }, { outcome: "FAIL", at: "2026-12-27T15:00:00Z" }],
  job: { id: "1", planId: "", projectId: "p", projectName: "Autenticación E2E", frameworks: ["Cypress"], status: "ERROR", trigger: "CI", artifacts: [] } as ExecutionJob,
  analysis: { id: "a", kind: "execution", subject: "1", status: "COMPLETED", createdAt: "2026-12-27T15:00:00Z", provider: "gemini", model: "m", result } as AiAnalysis<TriageResult>,
};

test("a run without results still has its PDF, in the language of the analysis", () => {
  const document = reportDocument(report);
  const text = JSON.stringify(document);
  assert.equal(document.language, "es");
  assert.match(text, /Por qué falló/);
  assert.doesNotMatch(text, /Tests de esta ejecución|NaN|undefined|Invalid Date/);
  assert.equal(fileNameOf(report), "autenticacion-e2e-fallo-2026-12-27.pdf");
});

test("text keeps every letter that a font has and drops what none can draw", () => {
  assert.deepEqual(rich("usa `npm` ya").map((run) => [run.text, run.font]), [["usa ", undefined], ["npm", "Mono"], [" ya", undefined]]);
  assert.deepEqual(fontRuns("Año ąć ✅").map((run) => [run.text, run.font]), [["Año ", undefined], ["ąć", "Second"], [" ", undefined]]);
  assert.match(fontRuns("a".repeat(100))[0]?.text ?? "", /\u200b/);
});

test("charts have no broken numbers with one part or empty days", () => {
  assert.match(donut([{ label: "Passed", value: 3, color: "#000" }], "100%", "passed"), /<circle/);
  assert.doesNotMatch(dayColumns([{ label: "1", passed: 0, failed: 0 }, { label: "2", passed: 0, failed: 1 }], 400), /NaN|Infinity/);
});

test("both sides are aligned only when the lines fill", () => {
  assert.equal(fillsLines(rich("Una frase normal con palabras cortas que ocupa varias líneas sin dejar huecos entre ellas porque ninguna es larga."), 200), true);
  assert.equal(fillsLines(rich("Configura la variable `CYPRESS_LOGIN_PASSWORD_VALUE` ahora"), 200), false);
});
