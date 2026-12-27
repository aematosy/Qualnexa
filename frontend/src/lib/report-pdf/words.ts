import type { Level, TriageResult, FlakyResult } from "../../types/ai.ts";

type Finding = TriageResult["findings"][number];
type Unstable = FlakyResult["tests"][number];

/** The words of the PDF, in the language that the analyst wrote in. */
const en = {
  locale: "en-US",
  briefing: "Quality summary", flaky: "Unstable tests", triage: "Failure analysis",
  page: (page: number, of: number) => `Page ${page} of ${of}`,
  lastDays: (days: number) => `Last ${days} days`,
  health: "Health", testsPassed: "Tests passed", unstableCount: "Unstable tests", ofTotal: (total: number) => `of ${total}`,
  noData: "No data", noRunsBefore: "No runs then", same: "The same",
  better: (points: number) => `${points} points better`, worse: (points: number) => `${points} points worse`,
  summary: "Summary", facts: "At a glance", risks: "Risks", todo: "What to do", highlights: "Good to know",
  runs: "Runs", runsPassed: "Runs that passed", tests: "Tests run", testsPassedRate: "Tests that passed", against: (days: number) => `Against the ${days} days before`,
  perDay: "Tests per day", results: "Results of the tests", history: "Last runs", historyHint: "Oldest first",
  commonFailures: "Most common failures", slowest: "Slowest tests", average: "average time", times: "times",
  passed: "Passed", failed: "Failed", skipped: "Skipped", flakyResult: "Passed on a retry", 
  recentRuns: "Latest runs", date: "Date", result: "Result", environment: "Environment", duration: "Duration", testsColumn: "Tests", branch: "Branch", commit: "Commit", framework: "Framework",
  later: (runs: number) => `${runs === 1 ? "One run" : `${runs} runs`} arrived after this summary was written: the charts include ${runs === 1 ? "it" : "them"}, the text does not.`,
  what: "What happened", why: "Why it failed", fix: "How to fix it", evidence: "Evidence", after: "After the fix",
  cause: "Cause", certainty: "Certainty", owner: "Who fixes it", releaseRisk: "Risk to release", explained: "Failures explained", causes: "Causes of the failures",
  whyChanges: "Why it changes", meanwhile: "Meanwhile", quarantine: "Set it apart", keep: "Keep it running", changes: "How often each test changes",
  testHistory: "This test in its last runs", finding: (index: number, total: number) => `Failure ${index} of ${total}`, unstableOne: (index: number, total: number) => `Test ${index} of ${total}`,
  run: { PASS: "Passed", FAIL: "Failed", ERROR: "Error", SKIP: "No result" },
  runMany: { PASS: "Passed", FAIL: "Failed", ERROR: "With an error", SKIP: "No result" },
  open: "Open this run in Qualnexa",
  written: (model: string, date: string) => `Text written by an AI (${model}) on ${date}, from the results stored in Qualnexa. The numbers and charts are calculated by Qualnexa. Check the conclusions before you decide.`,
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
  health: "Salud", testsPassed: "Tests correctos", unstableCount: "Tests inestables", ofTotal: (total) => `de ${total}`,
  noData: "Sin datos", noRunsBefore: "Sin ejecuciones", same: "Igual",
  better: (points) => `${points} puntos mejor`, worse: (points) => `${points} puntos peor`,
  summary: "Resumen", facts: "De un vistazo", risks: "Riesgos", todo: "Qué hacer", highlights: "Conviene saber",
  runs: "Ejecuciones", runsPassed: "Ejecuciones correctas", tests: "Tests ejecutados", testsPassedRate: "Tests correctos", against: (days) => `Frente a los ${days} días antes`,
  perDay: "Tests por día", results: "Resultado de los tests", history: "Últimas ejecuciones", historyHint: "La más antigua primero",
  commonFailures: "Fallos más repetidos", slowest: "Tests más lentos", average: "tiempo medio", times: "veces",
  passed: "Correctos", failed: "Fallidos", skipped: "Omitidos", flakyResult: "Correctos al repetir", 
  recentRuns: "Ejecuciones recientes", date: "Fecha", result: "Resultado", environment: "Entorno", duration: "Duración", testsColumn: "Tests", branch: "Rama", commit: "Commit", framework: "Framework",
  later: (runs) => `${runs === 1 ? "Una ejecución llegó" : `${runs} ejecuciones llegaron`} después de escribir este resumen: las gráficas ${runs === 1 ? "la" : "las"} incluyen, el texto no.`,
  what: "Qué pasó", why: "Por qué falló", fix: "Cómo arreglarlo", evidence: "Evidencia", after: "Después de arreglarlo",
  cause: "Causa", certainty: "Certeza", owner: "Quién lo arregla", releaseRisk: "Riesgo al publicar", explained: "Fallos explicados", causes: "Causas de los fallos",
  whyChanges: "Por qué cambia", meanwhile: "Mientras tanto", quarantine: "Apartarlo", keep: "Seguir ejecutándolo", changes: "Cuánto cambia cada test",
  testHistory: "Este test en sus últimas ejecuciones", finding: (index, total) => `Fallo ${index} de ${total}`, unstableOne: (index, total) => `Test ${index} de ${total}`,
  run: { PASS: "Correcta", FAIL: "Fallida", ERROR: "Error", SKIP: "Sin resultado" },
  runMany: { PASS: "Correctas", FAIL: "Fallidas", ERROR: "Con error", SKIP: "Sin resultado" },
  open: "Abrir esta ejecución en Qualnexa",
  written: (model, date) => `Texto escrito por una IA (${model}) el ${date} con los resultados guardados en Qualnexa. Los números y las gráficas los calcula Qualnexa. Revisa las conclusiones antes de decidir.`,
  level: { LOW: "Bajo", MEDIUM: "Medio", HIGH: "Alto" },
  verdict: { PRODUCT_BUG: "Error del producto", TEST_BUG: "Error del test", ENVIRONMENT: "Entorno", TEST_DATA: "Datos de prueba", FLAKY: "Test inestable", INFRASTRUCTURE: "Infraestructura", UNKNOWN: "Sin determinar" },
  team: { DEVELOPMENT: "Desarrollo", QA: "QA", DEVOPS: "DevOps", DATA: "Datos" },
  unstable: { TIMING: "Esperas", ORDER_DEPENDENCY: "Orden de los tests", SHARED_STATE: "Estado compartido", EXTERNAL_SERVICE: "Servicio externo", TEST_DATA: "Datos de prueba", ENVIRONMENT: "Entorno", UNKNOWN: "Sin determinar" },
};

export const WORDS = { en, es };
