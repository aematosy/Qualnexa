/** What the window shows for each state of the Agent. Only what the engine said; nothing is guessed. */
const RUNTIMES = { JAVA: "Java", NODE: "Node.js", PYTHON: "Python", DOTNET: ".NET" };
const TOOLS = { NPM: "npm", PNPM: "pnpm", YARN: "Yarn", MAVEN: "Maven", GRADLE: "Gradle", PIP: "pip", POETRY: "Poetry" };

const named = (names) => ({ type, version }) => [names[type] ?? type, version].filter(Boolean).join(" ");
const list = (items) => items.join(", ") || "Not detected";
const count = (total, word) => `${total} ${word.toLowerCase()}${total === 1 ? "" : "s"}`;

export function viewOf({ engine, folder, discovery }) {
  const facts = [["Engine", { starting: "Starting…", ready: "Ready", failed: "Not running" }[engine.status]]];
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
  return {
    facts,
    problem: [engine, discovery].filter(({ status }) => status === "failed").map(({ message }) => message).filter((message, at, all) => all.indexOf(message) === at).join(" "),
    canSelect: engine.status === "ready" && discovery.status !== "running",
    canRetry: engine.status === "failed",
  };
}
