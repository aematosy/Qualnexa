/**
 * Load on a disposable copy of Qualnexa, as it is published, with k6, Gatling
 * and Locust. Never point it at a real one. From backend/, after `npm run
 * build` at the root:
 *   npx tsx ../perf/run.mts [users,...] [seconds] [k6,gatling,locust]
 * The tools are downloaded like those of the projects. PGBIN: the folder of
 * PostgreSQL. Ends with 1 when something fails or is slower than the limits.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { install, requestText } from "../backend/src/environment/toolchain/tool-store.js";
import { installJava, installMaven, installUv } from "../backend/src/environment/toolchain/tools.js";
import { startPostgres } from "../e2e/postgres.mjs";

const K6 = "v2.4.0";
const LOCUST = "2.48.0";
/** What a person notices: no errors, and nearly every answer in under a second. */
const MAX_FAILED = 0.01;
const MAX_P95 = 1_000;

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const windows = process.platform === "win32";
const steps = (process.argv[2] ?? "100,300").split(",").map(Number);
const seconds = Number(process.argv[3] ?? 45);
const tools = (process.argv[4] ?? "k6,gatling,locust").split(",");
const PORT = 18098;
const url = `http://127.0.0.1:${PORT}`;
const directory = mkdtempSync(join(tmpdir(), "qualnexa-load-"));
const dataFile = join(directory, "data.json");
const context = { log: (text: string) => console.log(`  ${text}`), signal: new AbortController().signal };

interface Result { requests: number; perSecond: number; failed: number; median: number; p95: number; p99: number; max: number }
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function k6(): Promise<string> {
  const os = process.platform === "darwin" ? "macos" : windows ? "windows" : "linux";
  const file = `k6-${K6}-${os}-${process.arch === "arm64" ? "arm64" : "amd64"}.${os === "linux" ? "tar.gz" : "zip"}`;
  const from = `https://github.com/grafana/k6/releases/download/${K6}`;
  const sum = (await requestText(`${from}/k6-${K6}-checksums.txt`, context.signal)).split("\n").find((line) => line.endsWith(file))?.split(/\s+/)[0];
  if (!sum) throw new Error(`There is no ${file}`);
  const folder = await install({ label: `k6 ${K6}`, folder: `k6-${K6}`, url: `${from}/${file}`, checksum: { algorithm: "sha256", value: sum } }, context);
  const program = join(folder, windows ? "k6.exe" : "k6");
  if (!windows) spawnSync("chmod", ["+x", program]);
  return program;
}

async function command(tool: string, users: number): Promise<{ program: string; args: string[]; env?: Record<string, string> }> {
  if (tool === "k6") return { program: await k6(), args: ["run", "--quiet", join(here, "k6.js")] };
  if (tool === "locust") {
    return { program: await installUv(context), args: ["tool", "run", "--python", "3.13", "--from", `locust==${LOCUST}`, "locust", "-f", join(here, "locustfile.py"), "--headless", "--only-summary", "--host", url,
      "-u", String(users + 1), "-r", String(Math.ceil(users / 15)), "-t", `${seconds + 15}s`, "--exit-code-on-error", "0", "Person", "Pipeline"] };
  }
  const java = await installJava(21, context);
  const maven = await installMaven(context);
  return { program: join(maven, windows ? "mvn.cmd" : "mvn"), args: ["-B", "-q", "gatling:test"], env: { JAVA_HOME: java.home, PATH: [join(java.home, "bin"), process.env.PATH ?? ""].join(delimiter) } };
}

/** Gatling only prints its table. */
function gatlingResult(output: string): Result | undefined {
  const table = output.slice(output.lastIndexOf("Global Information"));
  const row = (name: string) => new RegExp(`> ${name}[^|\\n]*\\|?\\s*([\\d.,]+)`).exec(table)?.[1]?.replaceAll(",", "");
  const failed = new RegExp("> request count[^|\\n]*\\|\\s*[\\d,]+\\s*\\|\\s*[\\d,]+\\s*\\|\\s*([\\d,-]+)").exec(table)?.[1]?.replaceAll(",", "");
  if (!row("request count")) return undefined;
  const value = (name: string) => Number(row(name) ?? Number.NaN);
  return { requests: value("request count"), perSecond: value("mean throughput"), failed: Number(failed === "-" ? 0 : failed), median: value("response time 50th percentile"), p95: value("response time 95th percentile"), p99: value("response time 99th percentile"), max: value("max response time") };
}

async function measure(tool: string, users: number): Promise<Result | undefined> {
  const { program, args, env } = await command(tool, users);
  let output = "";
  await new Promise<void>((resolve) => {
    const child = spawn(program, args, { cwd: tool === "gatling" ? join(here, "gatling") : here, shell: windows && program.endsWith(".cmd"), env: { ...process.env, ...env, DATA: dataFile, URL: url, USERS: String(users), SECONDS: String(seconds) } });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
    child.on("close", () => resolve());
  });
  writeFileSync(join(directory, `${tool}-${users}.log`), output);
  const line = /^RESULT (.*)$/m.exec(output)?.[1];
  const result = line ? JSON.parse(line) as Result : tool === "gatling" ? gatlingResult(output) : undefined;
  if (!result) console.log(output.slice(-3_000));
  return result;
}

const database = startPostgres(directory, 55440);
const usage = join(directory, "usage.txt");
// Memory and how busy its only thread is, seen from inside.
writeFileSync(join(directory, "usage.mjs"), `import { appendFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
let before = performance.eventLoopUtilization();
setInterval(() => { const now = performance.eventLoopUtilization(); appendFileSync(${JSON.stringify(usage)}, Math.round(process.memoryUsage().rss / 1e6) + " " + performance.eventLoopUtilization(now, before).utilization.toFixed(2) + "\\n"); before = now; }, 1000).unref();`);

const seeded = spawnSync(process.execPath, ["--import", "tsx", join(here, "seed.mts"), String(Math.max(...steps)), dataFile], { cwd: join(root, "backend"), env: { ...process.env, DATABASE_URL: database.url, QUALNEXA_DATA_DIR: join(directory, "data") }, stdio: "inherit" });

const server = spawn(process.execPath, ["--import", pathToFileURL(join(directory, "usage.mjs")).href, "dist/server.js"], {
  cwd: join(root, "backend"), stdio: ["ignore", "ignore", "inherit"],
  env: {
    ...process.env, QUALNEXA_HOSTED: "true", NODE_ENV: "production", PORT: String(PORT), HOST: "127.0.0.1", FRONTEND_URL: "https://qualnexa.test", QUALNEXA_DATA_DIR: join(directory, "data"), DATABASE_URL: database.url,
    QUALNEXA_SECRET_KEY: randomBytes(32).toString("hex"), QUALNEXA_ADMIN_EMAILS: "user0@load.test", RESEND_API_KEY: "not-a-key", EMAIL_FROM: "Qualnexa <qualnexa@qualnexa.test>",
  },
});

let bad = seeded.status !== 0;
const table: string[] = [];
try {
  for (let attempt = 0; attempt < 60 && !await fetch(`${url}/api/platform/status`).then((answer) => answer.ok, () => false); attempt += 1) await wait(500);
  for (const users of steps) {
    for (const tool of tools) {
      rmSync(usage, { force: true });
      const result = await measure(tool, users);
      const samples = existsSync(usage) ? readFileSync(usage, "utf8").trim().split("\n").map((line) => line.split(" ").map(Number)) : [];
      const alive = await fetch(`${url}/api/platform/status`, { signal: AbortSignal.timeout(20_000) }).then((answer) => answer.ok, () => false);
      const good = result !== undefined && alive && result.requests > 0 && result.failed / result.requests < MAX_FAILED && result.p95 < MAX_P95;
      bad ||= !good;
      const ms = (value: number) => `${Math.round(value)} ms`;
      const line = result
        ? `| ${tool} | ${users} | ${result.requests} | ${result.perSecond.toFixed(0)}/s | ${result.failed} | ${ms(result.median)} | ${ms(result.p95)} | ${ms(result.p99)} | ${Math.max(...samples.map(([memory]) => memory ?? 0))} MB | ${Math.round(Math.max(...samples.map(([, busy]) => busy ?? 0)) * 100)} % | ${good ? "good" : alive ? "slow or failing" : "stopped answering"} |`
        : `| ${tool} | ${users} | it gave no result |`;
      console.log(line);
      table.push(line);
    }
  }
} finally {
  server.kill();
  await new Promise((resolve) => { if (server.exitCode !== null || server.signalCode !== null) resolve(undefined); else server.once("exit", resolve); });
  database.stop();
}
const report = ["| Tool | Users | Requests | Speed | Failed | Median | 95 % under | 99 % under | Memory | Busy | Result |", "|---|---|---|---|---|---|---|---|---|---|---|", ...table].join("\n");
console.log(`\n${report}\n\nLogs: ${directory}`);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
process.exit(bad ? 1 : 0);
