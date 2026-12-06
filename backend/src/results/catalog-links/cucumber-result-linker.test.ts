import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  ExecutionTestResult,
  SelectedTest,
} from "../../core/execution/model.js";

import {
  CucumberResultLinker,
} from "./cucumber-result-linker.js";

const linker = new CucumberResultLinker();

function planned(path: string, line: number, feature: string, name: string): SelectedTest {
  return { id: `${path}:${line}`, name, containerId: path, containerName: feature, containerType: "Feature", path, line, labels: ["@Login"] };
}

function reported(suite: string, name: string): ExecutionTestResult {
  return { id: `${suite}:${name}`, name, suite, status: "PASSED", tags: [] };
}

const candidates = [
  planned("features/login.feature", 11, "Login en OpenCart", "Login exitoso"),
  planned("features/login.feature", 20, "Login en OpenCart", "Login con datos"),
  planned("features/admin.feature", 5, "Admin", "Login exitoso"),
  planned("features/cart.feature", 7, "Carrito", "Agregar producto"),
];

test("feature title plus scenario title, or a title unique among the planned tests", () => {
  assert.equal(linker.link(reported("Login en OpenCart", "Login exitoso"), candidates)?.id, "features/login.feature:11");
  assert.equal(linker.link(reported("serenity.Runner", "Agregar producto"), candidates)?.id, "features/cart.feature:7");
});

test("outline examples link to their outline; repeated titles without feature stay unlinked", () => {
  assert.equal(linker.link(reported("Login con datos", "Example #1.2"), candidates)?.id, "features/login.feature:20");
  assert.equal(linker.link(reported("serenity.Runner", "Login exitoso"), candidates), undefined);
});

test("examples planned row by row still link to their scenario", () => {
  const rows = [17, 18].map((line) => ({ ...planned("features/registro.feature", 14, "Registro", "Ingresa los datos"), line, name: `Ingresa los datos · row ${line}` }));
  assert.equal(linker.link(reported("Ingresa los datos", "Example #1.1"), rows)?.id, "features/registro.feature:14");
  assert.equal(linker.link(reported("Registro", "Ingresa los datos"), rows)?.id, "features/registro.feature:14");
});
