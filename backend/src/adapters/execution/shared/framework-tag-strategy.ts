import {
  join,
} from "node:path";

export interface FrameworkTagStrategy {
  propertyName: string;
  formatValue: (expression: string) => string;
}

export function resolveFrameworkTagStrategy(
  frameworkIds: string[],
): FrameworkTagStrategy | undefined {

  if (frameworkIds.includes("karate")) {
    return {
      propertyName: "karate.options",

      formatValue: (expression) =>
        `--tags "${expression}"`,
    };
  }

  if (
    frameworkIds.includes("serenity") ||
    frameworkIds.includes("cucumber")
  ) {
    return {
      propertyName:
        "cucumber.filter.tags",

      formatValue: (expression) =>
        expression,
    };
  }

  return undefined;
}

export function resolveFrameworkEnvironmentProperty(
  frameworkIds: string[],
): string | undefined {

  if (frameworkIds.includes("karate")) {
    return "karate.env";
  }

  if (
    frameworkIds.includes("serenity") ||
    frameworkIds.includes("cucumber")
  ) {
    // Serenity selects the serenity.conf environment with -Denvironment.
    return "environment";
  }

  if (
    frameworkIds.includes("junit") ||
    frameworkIds.includes("testng")
  ) {
    // The usual name in projects that read it with System.getProperty.
    return "env";
  }

  return undefined;
}

/**
 * Properties that send a framework's own report to the execution's reports
 * directory, so it only contains this execution (Serenity aggregates every
 * result left in its output directory, old runs included).
 */
export function resolveFrameworkReportProperties(
  frameworkIds: string[],
  reportsDirectory: string,
): Record<string, string> {

  if (frameworkIds.includes("serenity")) {
    return {
      "serenity.outputDirectory":
        join(reportsDirectory, "serenity"),
    };
  }

  return {};
}
