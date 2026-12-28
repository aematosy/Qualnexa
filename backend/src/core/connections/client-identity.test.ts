import assert from "node:assert/strict";
import { test } from "node:test";

import { checkRedirect, clientReader, identityOf, registerClient } from "./client-identity.js";
import { ForbiddenAddressError, publicFetch } from "../net/outbound-fetch.js";

const ID = "https://app.test/oauth/client";
const GOOD = { client_id: ID, client_name: "App\u0000 one", redirect_uris: ["http://localhost/callback", "https://app.test/back"], token_endpoint_auth_method: "none" };
const answer = (body: unknown, init: ResponseInit = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { headers: { "content-type": "application/json" }, ...init });

test("an app with its own address (CIMD) is read there, and kept only as long as it says", async () => {
  process.env.QUALNEXA_SECRET_KEY ??= "a".repeat(64);
  let asked = 0;
  const read = clientReader(async () => { asked += 1; return answer(GOOD, { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } }); });
  const client = await read(ID, 0);
  assert.deepEqual(client, { name: "App one", redirects: GOOD.redirect_uris, registration: "CIMD", host: "app.test" });
  await read(ID, 299_000);
  assert.equal(asked, 1);
  await read(ID, 301_000);
  assert.equal(asked, 2);
  checkRedirect(client, "http://localhost:51234/callback");
  for (const other of ["http://localhost:51234/other", "http://127.0.0.1:51234/callback", "https://app.test:444/back", "https://evil.test/back"]) assert.throws(() => checkRedirect(client, other), other);
  assert.equal(identityOf(ID, client, "http://localhost:1/callback"), `cimd:${ID}`);
});

test("an address that is not of the app, is not right or is not public is not accepted", async () => {
  const wrong: [string, () => Response][] = [
    ["of another", () => answer({ ...GOOD, client_id: "https://app.test/oauth/other" })],
    ["with a secret", () => answer({ ...GOOD, client_secret: "x" })],
    ["with a key", () => answer({ ...GOOD, token_endpoint_auth_method: "private_key_jwt" })],
    ["nowhere to return", () => answer({ ...GOOD, redirect_uris: ["http://evil.test/cb"] })],
    ["not json", () => answer("<html>", { headers: { "content-type": "text/html" } })],
    ["broken", () => answer("{")],
    ["elsewhere", () => new Response(null, { status: 302, headers: { location: "https://b.test/x" } })],
    ["too large", () => answer({ ...GOOD, more: "x".repeat(20_000) })],
  ];
  for (const [what, response] of wrong) await assert.rejects(clientReader(async () => response())(ID), { error: "invalid_client" }, what);
  const never = clientReader(async () => { throw new Error("it must not be asked"); });
  for (const id of ["https://app.test", "https://app.test/", "https://app.test/a/../b", "https://app.test/a?x=1", "https://app.test/a#x", "https://u:p@app.test/a", "http://app.test/a", "https://app.test:8443/a", "nothing"]) await assert.rejects(never(id), { error: "invalid_client" }, id);
  // The real one, against the network of the server.
  for (const inside of ["https://127.0.0.1/a", "https://169.254.169.254/latest", "https://[::1]/a", "https://localhost/a"]) {
    await assert.rejects(publicFetch(inside), ForbiddenAddressError, inside);
    await assert.rejects(clientReader()(inside), { error: "invalid_client" }, inside);
  }
});

test("an app without an address registers itself (DCR), and is the same one from any port", async () => {
  const read = clientReader();
  const one = await read(registerClient("Codex", ["http://127.0.0.1:1000/cb"]));
  const two = await read(registerClient("Codex", ["http://127.0.0.1:2000/cb"]));
  assert.equal(one.registration, "DCR");
  assert.equal(identityOf("a", one, "http://127.0.0.1:1000/cb"), identityOf("b", two, "http://127.0.0.1:2000/cb"));
  assert.notEqual(identityOf("a", one, "http://127.0.0.1:1000/cb"), identityOf("a", { ...one, name: "Other" }, "http://127.0.0.1:1000/cb"));
});
