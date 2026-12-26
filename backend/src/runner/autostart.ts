import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { runnerDirectory } from "./config.js";

/** What starts the runner, the same on every system. */
export interface Launch {
  node: string;
  arguments: string[];
  directory: string;
  /** The terminal knows where Java or Maven are; a program started with the session does not. */
  environment: Record<string, string>;
}

const LABEL = "com.qualnexa.runner";
const SERVICE = "qualnexa-runner.service";
const KEEP = [
  "PATH", "JAVA_HOME", "LANG", "QUALNEXA_RUNNER_DIR", "QUALNEXA_TOOLS_DIR", "QUALNEXA_AUTO_TOOLS",
  // In a company network nothing outside can be reached without these.
  "NODE_EXTRA_CA_CERTS", "NODE_USE_SYSTEM_CA", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_USE_ENV_PROXY",
];
/** An address with a user and a password: it is not written to a file. */
const WITH_PASSWORD = /\/\/[^/]*@/;

/** The address of node that survives its updates: Homebrew and nvm keep each version in a folder of its own. */
export function stableNode(env: NodeJS.ProcessEnv = process.env, current = process.execPath): string {
  const real = realpathSync(current);
  const name = process.platform === "win32" ? "node.exe" : "node";
  const found = (env.PATH ?? "").split(delimiter).filter(Boolean).map((directory) => join(directory, name))
    .find((candidate) => existsSync(candidate) && realpathSync(candidate) === real);
  return found ?? current;
}

export function launch(env: NodeJS.ProcessEnv = process.env): Launch {
  const backend = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  return {
    node: stableNode(env),
    arguments: ["--import", pathToFileURL(join(backend, "node_modules", "tsx", "dist", "loader.mjs")).href, join(backend, "src", "runner", "main.ts"), "start"],
    directory: backend,
    environment: Object.fromEntries(KEEP.flatMap((name) => env[name] && !WITH_PASSWORD.test(env[name]) ? [[name, env[name]]] : [])),
  };
}

const xml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function launchAgent(what: Launch, log: string): string {
  const strings = (values: string[]) => values.map((value) => `    <string>${xml(value)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${strings([what.node, ...what.arguments])}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(what.directory)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(what.environment).map(([name, value]) => `    <key>${name}</key>\n    <string>${xml(value)}</string>`).join("\n")}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>30</integer>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;
}

export function systemdUnit(what: Launch): string {
  // systemd expands % and, in commands, $; both are written twice to be literal.
  const quote = (value: string) => `"${value.replace(/["\\]/g, "\\$&").replace(/%/g, "%%")}"`;
  return `[Unit]
Description=Qualnexa runner
After=network-online.target

[Service]
ExecStart=${[what.node, ...what.arguments].map((value) => quote(value).replace(/\$/g, "$$$$")).join(" ")}
WorkingDirectory=${what.directory.replace(/%/g, "%%")}
${Object.entries(what.environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}`).join("\n")}
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
`;
}

/** Windows starts what is in the Startup folder; this script opens no window. */
export function windowsScript(what: Launch): string {
  const text = (value: string) => value.replace(/"/g, '""');
  const command = [what.node, ...what.arguments].map((value) => `""${text(value)}""`).join(" ");
  return `Set shell = CreateObject("WScript.Shell")\r\nshell.CurrentDirectory = "${text(what.directory)}"\r\nshell.Run "${command}", 0, False\r\n`;
}

function quiet(command: string, args: string[]): void {
  try {
    execFileSync(command, args, { stdio: "ignore" });
  } catch {
    // It was not running, or not installed.
  }
}

const agentFile = () => join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const unitFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user", SERVICE);
const startupFile = () => join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "Qualnexa runner.vbs");

/** The file that makes it start with the session, on this system. */
export function autostartFile(): string | undefined {
  switch (process.platform) {
    case "darwin": return agentFile();
    case "linux": return unitFile();
    case "win32": return startupFile();
    default: return undefined;
  }
}

export function isInstalled(): boolean {
  const file = autostartFile();
  return file !== undefined && existsSync(file);
}

/** Starts the runner now and every time the session of this user opens. */
export async function install(): Promise<void> {
  const file = autostartFile();
  if (!file) throw new Error("This system has no automatic start here. Use `npm run runner -- start` and leave it open.");
  mkdirSync(dirname(file), { recursive: true });
  mkdirSync(runnerDirectory(), { recursive: true, mode: 0o700 });

  if (process.platform === "darwin") {
    writeFileSync(file, launchAgent(launch(), join(runnerDirectory(), "runner.log")));
    const session = `gui/${userInfo().uid}`;
    quiet("launchctl", ["bootout", `${session}/${LABEL}`]);
    // The one that was working takes a moment to leave, and until then the new one is refused.
    for (let attempt = 1; ; attempt += 1) {
      try {
        execFileSync("launchctl", ["bootstrap", session, file], { stdio: "pipe" });
        break;
      } catch (error) {
        if (attempt === 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  } else if (process.platform === "linux") {
    writeFileSync(file, systemdUnit(launch()));
    execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "pipe" });
    execFileSync("systemctl", ["--user", "enable", SERVICE], { stdio: "pipe" });
    execFileSync("systemctl", ["--user", "restart", SERVICE], { stdio: "pipe" });
  } else {
    // UTF-16 with its mark: the only way the script reads accents in a path.
    writeFileSync(file, Buffer.from(`\ufeff${windowsScript(launch())}`, "utf16le"));
    execFileSync("wscript.exe", [file], { stdio: "pipe" });
  }
}

/** Stops it, where the system can, and never starts it again by itself. */
export function uninstall(): void {
  const file = autostartFile();
  if (!file) return;
  if (process.platform === "darwin") quiet("launchctl", ["bootout", `gui/${userInfo().uid}/${LABEL}`]);
  if (process.platform === "linux") quiet("systemctl", ["--user", "disable", "--now", SERVICE]);
  rmSync(file, { force: true });
}
