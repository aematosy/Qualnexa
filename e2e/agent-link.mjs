/** Qualnexa Agent without its window: `agent/app/src-tauri/examples/link.rs`. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { until } from "./published.mjs";

const program = join(dirname(dirname(fileURLToPath(import.meta.url))), "agent/app/src-tauri/target/debug/examples", process.platform === "win32" ? "link.exe" : "link");

/** The Agent of one computer. With `engine`, the folder of the package, it also works. */
export class Agent {
  /** Everything it wrote, since the first time. */
  all = "";
  constructor(published, home, vault, engine, env = process.env) {
    assert.ok(existsSync(program), "Build it first: cargo build --example link");
    Object.assign(this, { published, home, vault, engine, env });
    mkdirSync(home);
  }
  open() {
    this.said = [];
    this.app = spawn(program, [this.published.url, this.home, this.vault, ...(this.engine ? [this.engine] : [])], { stdio: ["pipe", "pipe", "inherit"], env: this.env });
    createInterface({ input: this.app.stdout }).on("line", (line) => { this.all += `${line}\n`; this.said.push(JSON.parse(line)); });
    return this;
  }
  order(text) { this.app.stdin.write(`${text}\n`); }
  says = (what, matches, seconds) => until(() => `the Agent to say ${what}: ${JSON.stringify(this.said.slice(-5))}`, () => this.said.findLast(matches), seconds);
  is = (status, seconds) => until(() => `the Agent to be ${status}: ${JSON.stringify(this.said.slice(-5))}`, () => this.said.findLast((one) => one.server)?.status === status, seconds);
  /** What the browser that it opens shows after /#/pair/. */
  async connect() {
    const before = this.said.length;
    this.order("connect");
    const { opened } = await until("the browser", () => this.said.slice(before).find((one) => one.opened));
    assert.ok(opened.startsWith(`${this.published.url}/#/pair/`));
    return opened.split("/").at(-1);
  }
  async close() { const ended = new Promise((done) => this.app.once("exit", done)); this.order("stop"); assert.equal(await ended, 0); }
}
