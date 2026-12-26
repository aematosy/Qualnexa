import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  ExecutionTestResult,
  SelectedTest,
} from "../../core/execution/model.js";

import {
  KarateResultLinker,
} from "./karate-result-linker.js";

const linker = new KarateResultLinker();
const feature = "src/test/resources/features/api/create-booking.feature";

function planned(path: string, line: number, name: string): SelectedTest {
  return { id: `${path}:${line}`, name, containerId: path, containerName: path, containerType: "Feature", path, line, labels: ["@api"] };
}

function reported(suite: string, name: string): ExecutionTestResult {
  return { id: `demo.Runner:${suite}:${name}`, name, suite, status: "PASSED", tags: [] };
}

const candidates = [
  planned(feature, 9, "Crear una reserva aislada"),
  planned(feature, 20, "Crear reservas por lote"),
  planned("src/test/resources/features/api/auth.feature", 9, "Crear token"),
];

test("feature path and line identify the scenario", () => {
  const result = reported("[features/api/create-booking] Crear una reserva usando Karate", "[1:9] Crear una reserva aislada");
  assert.equal(linker.link(result, candidates)?.id, `${feature}:9`);
});

test("outline examples fall back to the title; other features never match", () => {
  assert.equal(linker.link(reported("[features/api/create-booking] X", "[2.1:24] Crear reservas por lote"), candidates)?.id, `${feature}:20`);
  assert.equal(linker.link(reported("[features/api/other] X", "[1:9] Crear una reserva aislada"), candidates), undefined);
});

test("the path alone, or line and title together, identify the scenario", () => {
  assert.equal(linker.link(reported("features/api/create-booking", "[1:9] Crear una reserva aislada"), candidates)?.id, `${feature}:9`);
  // Gradle names only the Java class.
  assert.equal(linker.link(reported("demo.Runner", "[1:9] Crear una reserva aislada"), candidates)?.id, `${feature}:9`);
  assert.equal(linker.link(reported("demo.Runner", "[1:9] Otra cosa"), candidates), undefined);
  assert.equal(linker.link(reported("demo.Runner", "[1:9] Crear una reserva aislada"), [...candidates, planned("copy.feature", 9, "Crear una reserva aislada")]), undefined);
});

test("outline examples link to the scenario above their Examples row", () => {
  const csv = "src/test/resources/features/api/csv-data-driven.feature";
  const outline = [planned(csv, 7, "Filtrar reservas desde CSV - <paramName>"), planned(csv, 30, "Otro")];
  assert.equal(linker.link(reported("[features/api/csv-data-driven] Consultas", "[1.2:14] Filtrar reservas desde CSV - lastname=Brown"), outline)?.id, `${csv}:7`);
  // A plain scenario never falls back to "closest above".
  assert.equal(linker.link(reported("[features/api/csv-data-driven] Consultas", "[1:14] Otra cosa"), outline), undefined);
});

test("an Examples row planned on its own links back to its scenario", () => {
  const feature = "src/test/resources/features/api/data-driven.feature";
  const row = { ...planned(feature, 17, "Consultar reservas · row 17"), id: `${feature}:7` };
  assert.equal(linker.link(reported("[features/api/data-driven] Datos", "[1.2:14] Consultar reservas"), [row])?.id, `${feature}:7`);

  const parametrized = { ...planned(feature, 16, "Filtrar por <name> · row 16"), id: `${feature}:7` };
  assert.equal(linker.link(reported("[features/api/data-driven] Datos", "[1.1:14] Filtrar por firstname"), [parametrized])?.id, `${feature}:7`);
});
