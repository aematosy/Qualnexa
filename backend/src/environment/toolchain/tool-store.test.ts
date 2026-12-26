import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { install, type Download } from "./tool-store.js";

let base: string;
let server: Server;
let requests: number;
let archive: Buffer;
/** Leaves the download half way. */
let hang: boolean;
const previous = process.env.QUALNEXA_TOOLS_DIR;

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-tools-"));
  process.env.QUALNEXA_TOOLS_DIR = join(base, "tools");
  mkdirSync(join(base, "tool-1", "bin"), { recursive: true });
  writeFileSync(join(base, "tool-1", "bin", "tool"), "works");
  execFileSync("tar", ["-czf", "tool.tar.gz", "tool-1"], { cwd: base });
  archive = readFileSync(join(base, "tool.tar.gz"));
  requests = 0;
  hang = false;
  server = createServer((_request, response) => {
    requests += 1;
    if (hang) { response.writeHead(200, { "content-length": archive.length }); response.write(archive.subarray(0, 10)); return; }
    response.end(archive);
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
  if (previous === undefined) delete process.env.QUALNEXA_TOOLS_DIR; else process.env.QUALNEXA_TOOLS_DIR = previous;
  rmSync(base, { recursive: true, force: true });
});

const download = (checksum = createHash("sha256").update(archive).digest("hex")): Download => ({
  label: "Tool 1", folder: "tool-1", url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/tool.tar.gz`, checksum: { algorithm: "sha256", value: checksum },
});
const context = (signal = new AbortController().signal) => ({ log: () => undefined, signal });
const left = () => readdirSync(join(base, "tools"));

test("downloads a tool once, also when two runs need it at the same time", async () => {
  const [one, two] = await Promise.all([install(download(), context()), install(download(), context())]);
  assert.equal(one, two);
  assert.equal(readFileSync(join(one, "bin", "tool"), "utf8"), "works");
  await install(download(), context());
  assert.equal(requests, 1);
  assert.deepEqual(left(), ["tool-1"]);
});

test("does not use a file that is not the published one", async () => {
  await assert.rejects(install(download("0".repeat(64)), context()), /damaged or was changed/);
  assert.deepEqual(left(), []);
});

test("stops when the run is cancelled and leaves nothing half done", async () => {
  hang = true;
  const cancel = new AbortController();
  setTimeout(() => cancel.abort(), 100);
  await assert.rejects(install(download(), context(cancel.signal)));
  assert.deepEqual(left(), []);
});

test("says which site cannot be reached", async () => {
  const wanted = download();
  await new Promise((resolve) => { server.close(resolve); });
  await assert.rejects(install(wanted, context()), /127\.0\.0\.1:\d+ cannot be reached \(ECONNREFUSED\)/);
});
