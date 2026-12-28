import assert from "node:assert/strict";
import dns from "node:dns";
import http, { type IncomingHttpHeaders, type ServerResponse } from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo, LookupFunction } from "node:net";
import { after, before, test } from "node:test";

import { clientReader } from "./client-identity.js";

/**
 * The address of an app is written by whoever asks, and the server goes to it.
 * Here everything of Qualnexa is the real one: only the names of the internet
 * and the last step, the cable, are of the test.
 */
const PUBLIC = "93.184.215.14";
let names: Record<string, string[] | (() => string[])> = {};
let serve: (path: string, response: ServerResponse) => void = () => undefined;
let visits: { path: string; headers: IncomingHttpHeaders }[] = [];
let connected: string[] = [];

const server = http.createServer((request, response) => {
  visits.push({ path: request.url ?? "", headers: request.headers });
  serve(request.url ?? "", response);
});
const real = { lookup: dns.lookup, request: https.request };

before(async () => {
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address() as AddressInfo;

  dns.lookup = ((name: string, _options: unknown, done: (error: Error | null, found?: { address: string; family: number }[]) => void) => {
    const found = names[name];
    const addresses = typeof found === "function" ? found() : found;
    if (addresses) done(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
    else done(Object.assign(new Error("not found"), { code: "ENOTFOUND" }));
  }) as typeof dns.lookup;

  https.request = ((url: URL, options: https.RequestOptions, answer: (incoming: http.IncomingMessage) => void) => {
    const check: LookupFunction = (name, asked, done) => {
      (options.lookup as LookupFunction)(name, asked, (error, address, family) => {
        if (error) return done(error, "", 0);
        connected.push(typeof address === "string" ? address : address.map((item) => item.address).join());
        // The certificate is always checked: nobody turned it off.
        assert.equal(options.rejectUnauthorized, undefined);
        return asked.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", family);
      });
    };
    return http.request({ ...options, host: url.hostname, path: url.pathname, port, lookup: check }, answer);
  }) as typeof https.request;
  syncBuiltinESMExports();
});

after(() => {
  Object.assign(dns, { lookup: real.lookup });
  Object.assign(https, { request: real.request });
  syncBuiltinESMExports();
  server.closeAllConnections();
  server.close();
});

const clean = (found: typeof names) => { names = found; visits = []; connected = []; };
const refused = async (id: string, what = id) => assert.rejects(clientReader()(id), (error: Error & { error?: string }) => {
  assert.equal(error.error, "invalid_client", what);
  // Whoever asks does not learn what there is inside.
  assert.ok(!/ECONN|ENOTFOUND|private|10\.0|timeout/i.test(error.message), error.message);
  return true;
}, what);
const document = (id: string) => JSON.stringify({ client_id: id, client_name: "App", redirect_uris: ["http://localhost/cb"] });
const json = { "content-type": "application/json" };

test("the control: a public address is read, and it is not told anything of anybody", async () => {
  clean({ "app.test": [PUBLIC] });
  const id = "https://app.test/client";
  serve = (_path, response) => response.writeHead(200, json).end(document(id));
  assert.equal((await clientReader()(id)).host, "app.test");
  assert.deepEqual(connected, [PUBLIC]);
  assert.deepEqual(Object.keys(visits[0]?.headers ?? {}).sort(), ["accept", "accept-encoding", "connection", "host"]);
});

test("an address of the inside is not visited, however it is written", async () => {
  clean({});
  for (const host of [
    "localhost", "127.0.0.1", "127.1", "2130706433", "0x7f000001", "0177.0.0.1", "0.0.0.0", "[::1]", "[::]", "10.0.0.1", "172.16.0.1", "192.168.0.1", "100.64.0.1",
    "169.254.1.1", "169.254.169.254", "[fe80::1]", "[fc00::1]", "[fd00:ec2::254]", "[::ffff:127.0.0.1]", "[::ffff:a9fe:a9fe]", "[64:ff9b::a9fe:a9fe]", "[2002:7f00:1::]",
  ]) await refused(`https://${host}/client`);
  for (const id of ["http://app.test/client", "https://user:pass@app.test/client", "https://app.test:22/client", "file:///etc/passwd", "ftp://app.test/x", "gopher://app.test/x"]) await refused(id);
  assert.deepEqual([visits, connected], [[], []]);
});

test("a name of the inside is not visited, not even mixed with a public one", async () => {
  clean({ "a.test": ["10.0.0.5"], "b.test": ["169.254.169.254"], "c.test": ["fd00::1"], "d.test": ["127.0.0.1"], "e.test": [PUBLIC, "10.0.0.5"], "f.test": ["::ffff:10.0.0.5"], "localhost.": ["127.0.0.1"] });
  for (const name of [...Object.keys(names), "unknown.test"]) await refused(`https://${name}/client`);
  assert.deepEqual([visits, connected], [[], []]);
});

test("a name that changes its answer is checked with the one that is used", async () => {
  let asked = 0;
  clean({ "rebind.test": () => { asked += 1; return asked === 1 ? [PUBLIC] : ["127.0.0.1"]; } });
  const id = "https://rebind.test/client";
  serve = (_path, response) => response.writeHead(200, json).end(document(id));
  const read = clientReader();
  await read(id);
  // One question for each visit: there is no moment between checking and connecting.
  assert.equal(asked, 1);
  await assert.rejects(read(id), { error: "invalid_client" });
  assert.deepEqual([asked, connected, visits.length], [2, [PUBLIC], 1]);
});

test("no redirect is followed: inside, outside or in a circle", async () => {
  clean({ "app.test": [PUBLIC], "other.test": [PUBLIC] });
  for (const status of [301, 302, 303, 307, 308]) {
    for (const location of ["https://127.0.0.1/x", "http://169.254.169.254/latest/meta-data", "https://other.test/client", "https://app.test/client"]) {
      visits = [];
      serve = (_path, response) => response.writeHead(status, { ...json, location }).end(document("https://app.test/client"));
      await refused("https://app.test/client", `${status} ${location}`);
      assert.equal(visits.length, 1);
    }
  }
});

test("a large, broken or endless answer is cut", async () => {
  clean({ "app.test": [PUBLIC] });
  const id = "https://app.test/client";
  let sent = 0;
  let closed = false;
  serve = (_path, response) => {
    response.writeHead(200, json);
    const more = setInterval(() => { sent += 4_096; response.write(" ".repeat(4_096)); }, 1);
    response.on("close", () => { clearInterval(more); closed = true; });
  };
  await refused(id, "endless");
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.ok(closed && sent < 1_000_000, `${sent}`);

  for (const body of ["{", "", "null", "[]", "\"x\"", "{\"client_id\":1}", "<html></html>"]) {
    serve = (_path, response) => response.writeHead(200, json).end(body);
    await refused(id, body);
  }
  serve = (_path, response) => response.writeHead(200, { ...json, "content-encoding": "gzip" }).end(Buffer.from("1f8b0800", "hex"));
  await refused(id, "compressed");
  serve = (_path, response) => { response.socket?.destroy(); };
  await refused(id, "cut");
});

test("a slow answer ends at five seconds, before or after it starts", { timeout: 15_000 }, async () => {
  clean({ "app.test": [PUBLIC] });
  const since = Date.now();
  let closed = 0;
  serve = (path, response) => {
    response.on("close", () => { closed += 1; });
    if (path === "/silent") return;
    response.writeHead(200, json);
    const drop = setInterval(() => response.write(" "), 500);
    response.on("close", () => { clearInterval(drop); });
  };
  await Promise.all([refused("https://app.test/silent"), refused("https://app.test/drops")]);
  const took = Date.now() - since;
  assert.ok(took >= 4_500 && took < 7_000, `${took}`);
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.equal(closed, 2);
});
