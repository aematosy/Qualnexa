/**
 * A disposable Qualnexa as it is published: hosted mode, PostgreSQL (PGBIN) and
 * emails that are only written in a file.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { startPostgres } from "./postgres.mjs";

const repository = dirname(dirname(fileURLToPath(import.meta.url)));

export async function until(what, check, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = await check();
    if (value) return value;
  }
  assert.fail(`Timed out: ${typeof what === "function" ? what() : what}`);
}

export const stop = async (child) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise((done) => child.once("exit", done));
  child.kill();
  await ended;
};

export class Published {
  log = "";
  constructor(directory, port) {
    this.url = `http://127.0.0.1:${port}`;
    this.mail = join(directory, "mail.txt");
    this.hook = join(directory, "mail.mjs");
    writeFileSync(this.hook, `import { appendFileSync } from "node:fs";
const real = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.resend.com")) return real(url, options);
  appendFileSync(${JSON.stringify(this.mail)}, options.body);
  return new Response("{}");
};`);
    this.database = startPostgres(directory, port + 1);
    this.env = {
      ...process.env, QUALNEXA_HOSTED: "true", NODE_ENV: "production", PORT: String(port), HOST: "127.0.0.1", FRONTEND_URL: "https://qualnexa.test", QUALNEXA_DATA_DIR: join(directory, "data"),
      DATABASE_URL: this.database.url, QUALNEXA_SECRET_KEY: randomBytes(32).toString("hex"), QUALNEXA_ADMIN_EMAILS: "admin@qualnexa.test", RESEND_API_KEY: "not-a-key", EMAIL_FROM: "Qualnexa <q@qualnexa.test>",
    };
  }
  async start() {
    this.server = spawn(process.execPath, ["--import", pathToFileURL(this.hook).href, "--import", "tsx", "src/server.ts"], { cwd: join(repository, "backend"), env: this.env });
    for (const stream of [this.server.stdout, this.server.stderr]) stream.on("data", (text) => { this.log += text; });
    await until("the server", () => fetch(`${this.url}/api/auth/providers`).then((answer) => answer.ok, () => false), 60);
  }
  stop() { return stop(this.server); }
  async end() { await this.stop(); this.database.stop(); }
}

/** Someone with a browser. */
export class Person {
  cookie = "";
  constructor(published) { this.published = published; }
  async ask(method, path, body) {
    const { url } = this.published;
    const answer = await fetch(url + path, { method, headers: { cookie: this.cookie, origin: url, ...(body && { "content-type": "application/json" }) }, ...(body && { body: JSON.stringify(body) }) });
    const set = answer.headers.getSetCookie().find((value) => value.startsWith("qnx_session="));
    if (set) this.cookie = set.split(";")[0];
    return { code: answer.status, body: await answer.json().catch(() => undefined) };
  }
  async register(email) {
    const { mail } = this.published;
    assert.ok((await this.ask("POST", "/api/auth/register", { name: "Ana", email, password: `Qn1!${randomBytes(12).toString("hex")}` })).code < 300);
    const token = await until("the email", () => existsSync(mail) && /\/#\/auth\/verify\?token=([^\s"&\\]+)/.exec(readFileSync(mail, "utf8"))?.[1]);
    assert.ok((await this.ask("POST", "/api/auth/verify-email", { token: decodeURIComponent(token) })).code < 300);
    return this;
  }
}
