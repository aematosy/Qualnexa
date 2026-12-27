import type { Level, TriageResult, FlakyResult } from "../../types/ai.ts";

type Finding = TriageResult["findings"][number];
type Unstable = FlakyResult["tests"][number];

/** The words of the PDF, in the language that the analyst wrote in. */
const en = {
  locale: "en-US",
  briefing: "Quality summary", flaky: "Unstable tests", triage: "Failure analysis",
  page: (page: number, of: number) => `Page ${page} of ${of}`,
  lastDays: (days: number) => `Last ${days} days`,
  file: { briefing: "quality", flaky: "unstable", triage: "failure" },
  health: "Health, out of 100", unstableCount: (total: number) => (total > 0 ? `unstable, of ${total} tests` : "unstable tests"),
  lastRun: "Last run", executed: "Executed", averageTime: "Average duration", perRun: "of each run", ofRuns: (runs: number) => `of ${runs} runs`, of: (part: number, total: number) => `${part} of ${total}`,
  healthWhy: "Where the health comes from", healthPart: (weight: number) => `counts ${weight}%`, noErrors: "Runs without technical errors", minus: (points: number) => `−${points} points`,
  testsOf: (runs: number) => (runs === 1 ? "Results of the tests in 1 run" : `Results of the tests in ${runs} runs`), testsOfRun: "Tests of this run",
  periodRuns: "Runs of the period", latestOf: (shown: number, total: number) => `the last ${shown} of ${total}`, localTime: (zone: string) => `local time, ${zone}`, run1: "Run",
  oldest: (from: string, to: string) => `From left to right: from ${from} to ${to}`,
  noData: "No data", noRunsBefore: "No runs then", same: "The same",
  better: (points: number) => `${points} points better`, worse: (points: number) => `${points} points worse`,
  summary: "Summary", facts: "At a glance", risks: "Risks", todo: "What to do", highlights: "Good to know",
  runs: "Runs", runsPassed: "Runs that passed", testsPassedRate: "Tests that passed", against: "Against the period before",
  perDay: "Tests per day",
  failures: "Failures of the period", topOf: (shown: number, total: number) => `the ${shown} most repeated of ${total}`, message: "Error", test: "Test", lastTime: "Last time", slowest: "Slowest tests", average: "average duration", times: "Times",
  passed: "Passed", failed: "Failed", skipped: "Skipped", flakyResult: "Passed on a retry", 
  date: "Date and time", result: "Result", environment: "Environment", duration: "Duration", testsColumn: "Tests", branch: "Branch", commit: "Commit", framework: "Framework",
  what: "What happened", why: "Why it failed", fix: "How to fix it", evidence: "Evidence", after: "After the fix",
  cause: "Cause", certainty: "Certainty", owner: "Who fixes it", releaseRisk: "Risk to release", explained: "Failures explained", causes: "Causes of the failures",
  whyChanges: "Why it changes", meanwhile: "Meanwhile", quarantine: "Set it apart", keep: "Keep it running", changes: "How often each test changes",
  testHistory: "This test in its last runs", finding: (index: number, total: number) => `Failure ${index} of ${total}`, unstableOne: (index: number, total: number) => `Test ${index} of ${total}`,
  run: { PASS: "Passed", FAIL: "Failed", ERROR: "Error", SKIP: "No result" },
  runMany: { PASS: "Passed", FAIL: "Failed", ERROR: "With an error", SKIP: "No result" },
  open: "Open this run in Qualnexa",
  analyzed: (date: string) => `Analyzed on ${date}`,
  written: (model: string, date: string) => `Text written by an AI (${model}) on ${date}, with the runs that Qualnexa had then. The numbers and charts are of those same runs and are calculated by Qualnexa. Check the conclusions before you decide.`,
  level: { LOW: "Low", MEDIUM: "Medium", HIGH: "High" } as Record<Level, string>,
  verdict: { PRODUCT_BUG: "Product bug", TEST_BUG: "Test bug", ENVIRONMENT: "Environment", TEST_DATA: "Test data", FLAKY: "Unstable test", INFRASTRUCTURE: "Infrastructure", UNKNOWN: "Unknown" } as Record<Finding["verdict"], string>,
  team: { DEVELOPMENT: "Development", QA: "QA", DEVOPS: "DevOps", DATA: "Data" } as Record<Finding["owner"], string>,
  unstable: { TIMING: "Waits", ORDER_DEPENDENCY: "Test order", SHARED_STATE: "Shared state", EXTERNAL_SERVICE: "External service", TEST_DATA: "Test data", ENVIRONMENT: "Environment", UNKNOWN: "Unknown" } as Record<Unstable["likelyCause"], string>,
};

export type Words = typeof en;

const es: Words = {
  locale: "es",
  briefing: "Resumen de calidad", flaky: "Tests inestables", triage: "Análisis del fallo",
  page: (page, of) => `Página ${page} de ${of}`,
  lastDays: (days) => `Últimos ${days} días`,
  file: { briefing: "calidad", flaky: "inestables", triage: "fallo" },
  health: "Salud, sobre 100", unstableCount: (total) => (total > 0 ? `inestables, de ${total} tests` : "tests inestables"),
  lastRun: "Última ejecución", executed: "Ejecutado", averageTime: "Duración media", perRun: "de cada ejecución", ofRuns: (runs) => `de ${runs} ejecuciones`, of: (part, total) => `${part} de ${total}`,
  healthWhy: "De dónde sale la salud", healthPart: (weight) => `pesa un ${weight}%`, noErrors: "Ejecuciones sin error técnico", minus: (points) => `−${points} puntos`,
  testsOf: (runs) => (runs === 1 ? "Resultado de los tests en 1 ejecución" : `Resultado de los tests en ${runs} ejecuciones`), testsOfRun: "Tests de esta ejecución",
  periodRuns: "Ejecuciones del periodo", latestOf: (shown, total) => `las ${shown} últimas de ${total}`, localTime: (zone) => `hora local, ${zone}`, run1: "Ejecución",
  oldest: (from, to) => `De izquierda a derecha: del ${from} al ${to}`,
  noData: "Sin datos", noRunsBefore: "Sin ejecuciones", same: "Igual",
  better: (points) => `${points} puntos mejor`, worse: (points) => `${points} puntos peor`,
  summary: "Resumen", facts: "De un vistazo", risks: "Riesgos", todo: "Qué hacer", highlights: "Conviene saber",
  runs: "Ejecuciones", runsPassed: "Ejecuciones correctas", testsPassedRate: "Tests correctos", against: "Frente al periodo anterior",
  perDay: "Tests por día",
  failures: "Fallos del periodo", topOf: (shown, total) => `los ${shown} más repetidos de ${total}`, message: "Error", test: "Test", lastTime: "Última vez", slowest: "Tests más lentos", average: "duración media", times: "Veces",
  passed: "Correctos", failed: "Fallidos", skipped: "Omitidos", flakyResult: "Correctos al repetir", 
  date: "Fecha y hora", result: "Resultado", environment: "Entorno", duration: "Duración", testsColumn: "Tests", branch: "Rama", commit: "Commit", framework: "Framework",
  what: "Qué pasó", why: "Por qué falló", fix: "Cómo arreglarlo", evidence: "Evidencia", after: "Después de arreglarlo",
  cause: "Causa", certainty: "Certeza", owner: "Quién lo arregla", releaseRisk: "Riesgo al publicar", explained: "Fallos explicados", causes: "Causas de los fallos",
  whyChanges: "Por qué cambia", meanwhile: "Mientras tanto", quarantine: "Apartarlo", keep: "Seguir ejecutándolo", changes: "Cuánto cambia cada test",
  testHistory: "Este test en sus últimas ejecuciones", finding: (index, total) => `Fallo ${index} de ${total}`, unstableOne: (index, total) => `Test ${index} de ${total}`,
  run: { PASS: "Correcta", FAIL: "Fallida", ERROR: "Error", SKIP: "Sin resultado" },
  runMany: { PASS: "Correctas", FAIL: "Fallidas", ERROR: "Con error", SKIP: "Sin resultado" },
  open: "Abrir esta ejecución en Qualnexa",
  analyzed: (date) => `Analizado el ${date}`,
  written: (model, date) => `Texto escrito por una IA (${model}) el ${date}, con las ejecuciones que había entonces en Qualnexa. Los números y las gráficas son de esas mismas ejecuciones y los calcula Qualnexa. Revisa las conclusiones antes de decidir.`,
  level: { LOW: "Bajo", MEDIUM: "Medio", HIGH: "Alto" },
  verdict: { PRODUCT_BUG: "Error del producto", TEST_BUG: "Error del test", ENVIRONMENT: "Entorno", TEST_DATA: "Datos de prueba", FLAKY: "Test inestable", INFRASTRUCTURE: "Infraestructura", UNKNOWN: "Sin determinar" },
  team: { DEVELOPMENT: "Desarrollo", QA: "QA", DEVOPS: "DevOps", DATA: "Datos" },
  unstable: { TIMING: "Esperas", ORDER_DEPENDENCY: "Orden de los tests", SHARED_STATE: "Estado compartido", EXTERNAL_SERVICE: "Servicio externo", TEST_DATA: "Datos de prueba", ENVIRONMENT: "Entorno", UNKNOWN: "Sin determinar" },
};

export const WORDS = { en, es };
