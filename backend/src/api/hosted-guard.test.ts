import assert from "node:assert/strict";
import { connect, type AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";

import { AccountService } from "../core/accounts/account-service.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { installAuthGuard } from "./auth-guard.js";
import { clientIp, installHostedGuard } from "./hosted-guard.js";
import { webRoutes } from "./web-routes.js";

let cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.reverse()) await step();
  cleanup = [];
});

/** Sends the address exactly as written: clients clean it before sending. */
async function rawGet(app: FastifyInstance, target: string): Promise<string> {
  if (!app.server.listening) await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () => socket.write(`GET ${target} HTTP/1.1\r\nHost: q.test\r\nConnection: close\r\n\r\n`));
    socket.on("data", (chunk) => { answer += String(chunk); }).on("end", () => resolve(answer)).on("error", reject);
  });
}

test("no way of writing the address skips the sign-in", async () => {
  const database = await useTempDatabase();
  const app = Fastify();
  cleanup.push(() => database.dispose(), () => app.close());
  await app.register(cookie);
  installAuthGuard(app, new AccountService());
  app.get("/api/projects", async () => "PRIVATE");

  for (const target of ["/api/projects", "/%61pi/projects", "/%61%70%69/projects?a=1", "/api/%70rojects", "http://q.test/api/projects", "//api/projects", "/api%2Fprojects", "/x/../api/projects"]) {
    const answer = await rawGet(app, target);
    assert.doesNotMatch(answer, /PRIVATE/, target);
    assert.match(answer, /^HTTP\/1.1 (401|404)/, target);
  }
});

test("published, only the routes of the list answer", async () => {
  const app = Fastify();
  cleanup.push(() => app.close());
  installHostedGuard(app);
  for (const url of ["/api/projects", "/api/filesystem/roots", "/api/something/new"]) app.get(url, async () => "OK");
  for (const url of ["/api/executions/plan", "/api/executions/jobs", "/api/projects/upload", "/api/projects/ci"]) app.post(url, async () => "OK");

  const status = async (method: "GET" | "POST" | "HEAD", url: string) => (await app.inject({ method, url })).statusCode;
  assert.equal(await status("GET", "/api/projects"), 200);
  assert.equal(await status("HEAD", "/api/projects"), 200);
  assert.equal(await status("POST", "/api/projects/ci"), 200);
  assert.equal(await status("GET", "/api/filesystem/roots"), 403);
  assert.equal(await status("GET", "/%61pi/filesystem/roots"), 403);
  assert.equal(await status("GET", "/api/something/new"), 403);
  for (const url of ["/api/executions/plan", "/api/executions/jobs", "/api/projects/upload"]) assert.equal(await status("POST", url), 403, url);
});

test("the address of the visitor comes only from the configured header", () => {
  const request = { ip: "10.0.0.1", headers: { "cf-connecting-ip": "8.8.4.4", "x-forwarded-for": "1.1.1.1" } } as unknown as FastifyRequest;
  const hosted = { QUALNEXA_HOSTED: "true" };
  assert.equal(clientIp(request, {}), "10.0.0.1");
  assert.equal(clientIp(request, { QUALNEXA_CLIENT_IP_HEADER: "cf-connecting-ip" }), "10.0.0.1");
  assert.equal(clientIp(request, hosted), "10.0.0.1");
  assert.equal(clientIp(request, { ...hosted, QUALNEXA_CLIENT_IP_HEADER: "CF-Connecting-IP" }), "8.8.4.4");
  assert.equal(clientIp({ ip: "10.0.0.1", headers: { h: "not an ip" } } as unknown as FastifyRequest, { ...hosted, QUALNEXA_CLIENT_IP_HEADER: "h" }), "10.0.0.1");
});

test("serves the web and the API from the same address", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qnx-web-"));
  mkdirSync(join(directory, "assets"));
  writeFileSync(join(directory, "index.html"), "<!doctype html><html><head><script>one()</script></head><body>APP</body></html>");
  writeFileSync(join(directory, "assets", "app-1.js"), "x");
  writeFileSync(join(directory, "favicon.svg"), "<svg/>");

  const app = Fastify();
  cleanup.push(() => rmSync(directory, { recursive: true, force: true }), () => app.close());
  await webRoutes(app, directory);
  app.get("/api/data", async () => ({ ok: true }));

  const home = await app.inject("/");
  assert.match(home.body, /<meta name="qualnexa-mode" content="hosted" \/>/);
  assert.equal(home.headers["cache-control"], "no-cache");
  assert.match(String(home.headers["content-security-policy"]), /script-src 'self' 'sha256-[A-Za-z0-9+/]{43}='.*frame-ancestors 'none'/);
  assert.match(String((await app.inject("/assets/app-1.js")).headers["cache-control"]), /immutable/);
  assert.equal((await app.inject("/favicon.svg")).headers["cache-control"], "no-cache");
  assert.equal((await app.inject("/api/data")).headers["cache-control"], "no-store");

  const page = { headers: { accept: "text/html" } };
  assert.equal((await app.inject({ url: "/projects", ...page })).statusCode, 302);
  const unknown = await app.inject({ url: "/api/nothing", ...page });
  assert.deepEqual([unknown.statusCode, unknown.json().code], [404, "not_found"]);
  assert.equal((await app.inject("/assets/gone.js")).statusCode, 404);
  assert.doesNotMatch(await rawGet(app, "/../../../../etc/hosts"), /localhost/);
  assert.doesNotMatch(await rawGet(app, "/%2e%2e/%2e%2e/%2e%2e/%2e%2e/etc/hosts"), /localhost/);

  await assert.rejects(webRoutes(Fastify(), join(directory, "missing")), /npm run build/);
});
