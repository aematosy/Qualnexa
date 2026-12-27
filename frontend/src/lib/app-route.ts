/**
 * The address (URL hash) is the single source of truth for what the workspace
 * shows. Pure functions: the shell uses them, tests cover them.
 */

export const SECTIONS = {
  DASHBOARD: "",
  PROJECTS: "projects",
  EXECUTIONS: "executions",
  ENVIRONMENTS: "environments",
  HISTORY: "history",
  REPORTS: "reports",
  COMPARE: "compare",
  INTEGRATIONS: "integrations",
  AI_INSIGHTS: "ai",
  SETTINGS: "settings",
} as const;

export type Section = keyof typeof SECTIONS;

export const SETTINGS_TABS = [
  "PROFILE", "TEAM", "USAGE", "ACTIVITY", "COMPUTERS", "GITHUB", "NOTIFICATIONS", "AI", "EMAIL", "SIGN_IN", "LIMITS", "STORAGE",
  "GENERAL", "EXECUTION", "RUNTIMES", "PROJECT_ACCESS", "APPEARANCE", "ABOUT",
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];
export type ProjectTab = "OVERVIEW" | "RUNS";

export type AppRoute =
  | { view: "SECTION"; section: Exclude<Section, "SETTINGS" | "AI_INSIGHTS"> }
  | { view: "SETTINGS"; tab: SettingsTab }
  | { view: "AI"; executionId?: string; tab?: "ASK" | "APPS" }
  /** An Agent asks to connect its computer. */
  | { view: "PAIR"; pairingId: string }
  /** An AI app asks to read this Qualnexa. */
  | { view: "CONNECT_APP"; request: string }
  | { view: "PROJECT"; projectId: string; tab: ProjectTab }
  /** `projectId` is set when the run was opened from its project. */
  | { view: "RUN"; executionId: string; projectId?: string };

const HOME: AppRoute = { view: "SECTION", section: "DASHBOARD" };

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Unknown addresses open the dashboard. */
export function parseRoute(hash: string): AppRoute {
  const path = hash.replace(/^#/, "").split("?")[0] ?? "";
  const [root = "", id, child, childId] = path.split("/").filter(Boolean).map(decode);

  if (root === "projects" && id) {
    if (child === "runs") {
      return childId ? { view: "RUN", executionId: childId, projectId: id } : { view: "PROJECT", projectId: id, tab: "RUNS" };
    }
    return { view: "PROJECT", projectId: id, tab: "OVERVIEW" };
  }

  if (root === "reports" && id) return { view: "RUN", executionId: id };
  if (root === "pair" && id) return { view: "PAIR", pairingId: id };
  if (root === "connect-app" && id) return { view: "CONNECT_APP", request: id };
  if (root === "ai" && id === "apps") return { view: "AI", tab: "APPS" };
  if (root === "ai" && id === "ask" && child) return { view: "AI", tab: "ASK", executionId: child };
  if (root === "ai") return id ? { view: "AI", executionId: id } : { view: "AI" };

  if (root === "settings") {
    const tab = SETTINGS_TABS.find((item) => item === id?.toUpperCase().replaceAll("-", "_"));
    return { view: "SETTINGS", tab: tab ?? "PROFILE" };
  }

  const section = (Object.keys(SECTIONS) as Section[]).find((key) => SECTIONS[key] === root);
  return section && section !== "SETTINGS" && section !== "AI_INSIGHTS" ? { view: "SECTION", section } : HOME;
}

export function formatRoute(route: AppRoute): string {
  const id = encodeURIComponent;

  switch (route.view) {
    case "SECTION": return `#/${SECTIONS[route.section]}`;
    case "SETTINGS": return `#/settings/${route.tab.toLowerCase().replaceAll("_", "-")}`;
    case "AI":
      if (route.tab === "APPS") return "#/ai/apps";
      if (route.tab === "ASK" && route.executionId) return `#/ai/ask/${id(route.executionId)}`;
      return route.executionId ? `#/ai/${id(route.executionId)}` : "#/ai";
    case "CONNECT_APP": return `#/connect-app/${id(route.request)}`;
    case "PAIR": return `#/pair/${id(route.pairingId)}`;
    case "PROJECT": return `#/projects/${id(route.projectId)}${route.tab === "RUNS" ? "/runs" : ""}`;
    case "RUN": return route.projectId
      ? `#/projects/${id(route.projectId)}/runs/${id(route.executionId)}`
      : `#/reports/${id(route.executionId)}`;
  }
}

/** Menu entry highlighted for a route. */
export function sectionOf(route: AppRoute): Section {
  switch (route.view) {
    case "SECTION": return route.section;
    case "SETTINGS":
    case "PAIR": return "SETTINGS";
    case "AI":
    case "CONNECT_APP": return "AI_INSIGHTS";
    case "PROJECT": return "PROJECTS";
    case "RUN": return route.projectId ? "PROJECTS" : "REPORTS";
  }
}
