/** What the window shows for each state of the Agent. Only what the engine and Qualnexa said; nothing is guessed. */
/** Its title and what it means for the person. */
const CLOUD = {
  starting: ["Starting…", "If this computer asks, let Qualnexa Agent use the permission it keeps."],
  disconnected: ["Not connected", "Connect this computer to run its tests from Qualnexa."],
  pairing: ["Press Allow in your browser", "Qualnexa is asking there for your permission."],
  expired: ["Pairing expired", "Nobody pressed Allow in time. Ask again."],
  online: ["Connected", "You can close this window. Go on in Qualnexa."],
  offline: ["Connecting…", "Qualnexa Agent keeps trying on its own."],
  revoked: ["Disconnected from Qualnexa", "It was disconnected on the web. Nothing was deleted from this computer."],
  error: ["Not connected", ""],
};

export function viewOf({ agent: { engine, work }, cloud }) {
  const [title, detail] = CLOUD[cloud.status];
  const failed = engine.status === "failed";
  return {
    title: cloud.status === "online" ? `Connected to ${new URL(cloud.server).host}` : title,
    detail,
    computer: cloud.name,
    engine: { starting: "Starting…", ready: "Ready", failed: "Not running" }[engine.status],
    version: engine.status === "ready" ? `Test engine ${engine.version.engineVersion}` : "Test engine",
    work: work.running ? `Running ${work.running}` : "Projects",
    projects: work.projects.join(", ") || "Add them in Qualnexa.",
    problem: [...new Set([cloud.message, cloud.note, failed && engine.message, work.message].filter(Boolean))].join(" "),
    connect: { disconnected: "Connect to Qualnexa", revoked: "Connect to Qualnexa", expired: "Try Again", pairing: "Open the browser again" }[cloud.status],
    canCancel: cloud.status === "pairing",
    canOpen: cloud.status === "online",
    canRetry: failed,
  };
}
