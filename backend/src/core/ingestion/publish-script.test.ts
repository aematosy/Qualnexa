import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const SCRIPT = fileURLToPath(new URL("../../../../ci/qualnexa-publish.sh", import.meta.url));

// The script runs in the pipeline (Linux, or Git Bash), not where Qualnexa is.
test("the script sends the report it finds, the one it is told, or none", { skip: process.platform === "win32" }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "qualnexa-script-"));
  const received: string[][] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => {
      received.push([...Buffer.concat(chunks).toString("latin1").matchAll(/filename="([^"]+)"/g)].map((match) => match[1] as string));
      response.writeHead(201, { "Content-Type": "application/json" }).end('{"executionId":"1","status":"PASSED"}');
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });

  try {
    mkdirSync(join(directory, "target/karate-reports"), { recursive: true });
    mkdirSync(join(directory, "my report"));
    writeFileSync(join(directory, "r.xml"), "<testsuite/>");
    writeFileSync(join(directory, "target/karate-reports/index.html"), "x");
    writeFileSync(join(directory, "my report/index.html"), "x");

    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const artifact of [undefined, "my report", "none", "missing"]) {
      const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, QUALNEXA_URL: url, QUALNEXA_TOKEN: "t", ...(artifact ? { QUALNEXA_ARTIFACT: artifact } : {}) };
      await promisify(execFile)("bash", [SCRIPT, "r.xml"], { cwd: directory, env });
    }
    assert.deepEqual(received, [["r.xml", "karate-reports.zip"], ["r.xml", "my report.zip"], ["r.xml"], ["r.xml"]]);
  } finally {
    server.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
