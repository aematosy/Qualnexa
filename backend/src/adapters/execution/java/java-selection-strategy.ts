import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { ExecutionPlan, SelectedTest } from "../../../core/execution/model.js";
import { classOfPath } from "../../frameworks/java-test-parser.js";
import type { FrameworkSelectionOverride, FrameworkSelectionStrategy } from "../contracts/framework-selection-strategy.js";

/** The names that Failsafe takes as integration tests. */
const INTEGRATION = /(^|\.)(IT\w+|\w+(IT|ITCase))([#$]|$)/;
/** No class is called so: that part of the build runs nothing. */
const NONE = "NoneOfThem";

/**
 * JUnit and TestNG tests by class and method, the way of Maven
 * (`com.example.LoginTest#works+fails`); the Gradle adapter writes it in its
 * own. Tags too: the tests that have them are named, so what runs is exactly
 * what was shown, whatever the version of JUnit.
 */
export class JavaSelectionStrategy implements FrameworkSelectionStrategy {
  constructor(readonly frameworkId: string) {}

  async resolve(root: string, plan: ExecutionPlan, selectedTests: SelectedTest[]): Promise<FrameworkSelectionOverride | undefined> {
    if (plan.selection.type === "ALL") return undefined;
    if (selectedTests.some((test) => !/\.(java|kt)$/.test(test.path))) throw new Error("The chosen tests belong to several tools of the project. Choose the ones of a single tool.");

    const chosen = new Map<string, Set<string>>();
    for (const test of selectedTests) {
      const [method = "", ...outer] = test.id.slice(test.id.indexOf("#") + 1).split("$").reverse();
      const name = [classOfPath(test.path), ...outer.reverse()].join("$");
      // The whole class, with the ones inside it and what is only known when it runs.
      const whole = plan.selection.type === "CONTAINER";
      const methods = chosen.get(name) ?? new Set();
      if (!whole) methods.add(method);
      chosen.set(name, methods);
    }
    const filters = [...chosen].map(([name, methods]) => methods.size > 0 ? `${name}#${[...methods].join("+")}` : name);
    // In a project with modules, the others have none of them and that is no failure.
    const properties: Record<string, string> = { "surefire.failIfNoSpecifiedTests": "false", failIfNoTests: "false" };

    // Maven leaves the integration tests to Failsafe, which has its own option.
    const pom = await readFile(join(root, "pom.xml"), "utf8").catch(() => "");
    if (!/maven-failsafe-plugin[\s\S]*?<goal>\s*integration-test/.test(pom)) return { properties, testClassFilter: filters };
    const integration = filters.filter((filter) => INTEGRATION.test(filter));
    const others = filters.filter((filter) => !INTEGRATION.test(filter));
    return {
      properties: { ...properties, "failsafe.failIfNoSpecifiedTests": "false", "it.test": integration.join(",") || NONE },
      testClassFilter: others.length > 0 ? others : [NONE],
    };
  }
}
