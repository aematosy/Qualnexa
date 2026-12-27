/** What the window shows for each state of the Agent. Only what the engine and Qualnexa said; nothing is guessed. */
const RUNTIMES = { JAVA: "Java", NODE: "Node.js", PYTHON: "Python", DOTNET: ".NET" };
const TOOLS = { NPM: "npm", PNPM: "pnpm", YARN: "Yarn", MAVEN: "Maven", GRADLE: "Gradle", PIP: "pip", POETRY: "Poetry" };
const CLOUD = {
  disconnected: "Not connected", pairing: "Press Allow in your browser", expired: "Pairing expired", online: "Connected",
  offline: "Connecting…", revoked: "Disconnected from Qualnexa", error: "Not connected",
};

const named = (names) => ({ type, version }) => [names[type] ?? type, version].filter(Boolean).join(" ");
const list = (items) => items.join(", ") || "Not detected";
const count = (total, word) => `${total} ${word.toLowerCase()}${total === 1 ? "" : "s"}`;

export function viewOf({ agent: { engine, folder, discovery }, cloud }) {
  const facts = [
    ["Qualnexa", cloud.status === "online" ? `Connected to ${new URL(cloud.server).host}` : CLOUD[cloud.status]],
    ["Computer", cloud.name],
    ["Engine", { starting: "Starting…", ready: "Ready", failed: "Not running" }[engine.status]],
  ];
  if (engine.status === "ready") facts.push(["Version", engine.version.engineVersion]);
  if (folder) facts.push(["Folder", folder]);
  if (discovery.status === "running") facts.push(["Project", "Looking for tests…"]);
  if (discovery.status === "found") {
    const { name, frameworks, runtimes, buildTools, tests } = discovery.project;
    facts.push(
      ["Project", name],
      ["Framework", list(frameworks.map(({ name, version }) => [name, version].filter(Boolean).join(" ")))],
      ["Runtime", list(runtimes.map(named(RUNTIMES)))],
      ["Build tool", list(buildTools.map(named(TOOLS)))],
      ["Tests", tests.groups.map((group) => `${count(group.tests, group.test)} in ${count(group.containers, group.container)}`).join(", ") || String(tests.total)],
    );
  }
  const problems = [cloud.message, cloud.note, ...[engine, discovery].filter(({ status }) => status === "failed").map(({ message }) => message)];
  return {
    facts,
    problem: [...new Set(problems.filter(Boolean))].join(" "),
    connect: { disconnected: "Connect to Qualnexa", revoked: "Connect to Qualnexa", expired: "Try Again", pairing: "Open the browser again" }[cloud.status],
    canCancel: cloud.status === "pairing",
    canSelect: engine.status === "ready" && discovery.status !== "running",
    canRetry: engine.status === "failed",
  };
}
