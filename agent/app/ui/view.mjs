/** What the window shows for each state of the Agent. Only what the engine and Qualnexa said; nothing is guessed. */
const RUNTIMES = { JAVA: "Java", NODE: "Node.js", PYTHON: "Python", DOTNET: ".NET" };
const TOOLS = { NPM: "npm", PNPM: "pnpm", YARN: "Yarn", MAVEN: "Maven", GRADLE: "Gradle", PIP: "pip", POETRY: "Poetry" };
/** Its title and what it means for the person. */
const CLOUD = {
  disconnected: ["Not connected", "Connect this computer to see it in Qualnexa."],
  pairing: ["Press Allow in your browser", "Qualnexa is asking there for your permission."],
  expired: ["Pairing expired", "Nobody pressed Allow in time. Ask again."],
  online: ["Connected", "It stays online while this window is open."],
  offline: ["Connecting…", "Qualnexa Agent keeps trying on its own."],
  revoked: ["Disconnected from Qualnexa", "It was disconnected on the web. Nothing was deleted from this computer."],
  error: ["Not connected", ""],
};

const named = (names) => ({ type, version }) => [names[type] ?? type, version].filter(Boolean).join(" ");
const list = (items) => items.join(", ") || "Not detected";
const count = (total, word) => `${total} ${word.toLowerCase()}${total === 1 ? "" : "s"}`;

export function viewOf({ agent: { engine, folder, discovery }, cloud }) {
  const [title, detail] = CLOUD[cloud.status];
  const project = discovery.status === "found" ? discovery.project : undefined;
  const problems = [cloud.message, cloud.note, ...[engine, discovery].filter(({ status }) => status === "failed").map(({ message }) => message)];
  return {
    title: cloud.status === "online" ? `Connected to ${new URL(cloud.server).host}` : title,
    detail,
    computer: cloud.name,
    engine: { starting: "Starting…", ready: "Ready", failed: "Not running" }[engine.status],
    version: engine.status === "ready" ? `Test engine ${engine.version.engineVersion}` : "Test engine",
    project: project?.name ?? (discovery.status === "running" ? "Looking for tests…" : "Test project"),
    folder: folder ?? "Its folder stays on this computer.",
    facts: project ? [
      ["Framework", list(project.frameworks.map(({ name, version }) => [name, version].filter(Boolean).join(" ")))],
      ["Tests", project.tests.groups.map((group) => `${count(group.tests, group.test)} in ${count(group.containers, group.container)}`).join(", ") || String(project.tests.total)],
      ["Runtime", list(project.runtimes.map(named(RUNTIMES)))],
      ["Build tool", list(project.buildTools.map(named(TOOLS)))],
    ] : [],
    problem: [...new Set(problems.filter(Boolean))].join(" "),
    connect: { disconnected: "Connect to Qualnexa", revoked: "Connect to Qualnexa", expired: "Try Again", pairing: "Open the browser again" }[cloud.status],
    canCancel: cloud.status === "pairing",
    looking: discovery.status === "running",
    canSelect: engine.status === "ready" && discovery.status !== "running",
    selectLabel: folder ? "Change Folder" : "Select Folder",
    canRetry: engine.status === "failed",
  };
}
