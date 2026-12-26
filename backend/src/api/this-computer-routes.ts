import { randomBytes } from "node:crypto";

import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { readConfig } from "../runner/config.js";
import { connectTo, keepRunning } from "../runner/setup.js";
import { messageOf } from "../runner/worker.js";

export const CONNECT_PATH = "/connect-computer";

export interface ThisComputer {
  connectTo: typeof connectTo;
  keepRunning: typeof keepRunning;
}

const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Someone sitting at this computer: not the network, nor a page that points its own domain here. */
function isFromHere(request: FastifyRequest): boolean {
  const host = `http://${request.headers.host ?? ""}`;
  return /^(::ffff:)?127\.|^::1$/.test(request.ip) && URL.canParse(host) && LOCAL_NAMES.has(new URL(host).hostname);
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** The address and the code come after the #, which is never sent or written to a log. */
function page(nonce: string, current: string | undefined): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect this computer · Qualnexa</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;--bg:#eff2f8;--card:#fff;--text:#111b2a;--soft:#566375;--line:#d3dae2;--accent:#2b5ce6;--bad:#b9252c;--good:#0a7038}
@media (prefers-color-scheme:dark){:root{--bg:#0a1019;--card:#131b26;--text:#e9eef5;--soft:#9aa7b7;--line:#2e3a4b;--accent:#3c68ea;--bad:#ff9296;--good:#5bd592}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,sans-serif}
main{width:100%;max-width:480px;padding:28px;border:1px solid var(--line);border-radius:16px;background:var(--card)}
h1{margin:0 0 12px;font-size:21px;line-height:1.3}p,ul{margin:0 0 14px;color:var(--soft)}ul{padding-left:20px}
.address{padding:12px;border:1px solid var(--line);border-radius:10px;color:var(--text);font-weight:600;overflow-wrap:anywhere}
.row{display:flex;gap:10px;margin-top:20px}button{padding:10px 20px;border:1px solid var(--line);border-radius:10px;background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer}
#allow{border-color:var(--accent);background:var(--accent);color:#fff}button:disabled{opacity:.55;cursor:default}
#state{margin:16px 0 0}#state:empty{display:none}.bad{color:var(--bad)}.good{color:var(--good)}[hidden]{display:none!important}
</style></head>
<body><main>
<div id="ask"><h1>Allow this page to run tests on this computer?</h1>
<p class="address" id="address"></p>
<ul><li>It runs only the tests of the folders you choose here.</li><li>It keeps working after you close Qualnexa, and starts with the computer.</li><li>You can disconnect it in Settings → Computers.</li></ul>
${current ? `<p id="current" data-server="${escapeHtml(current)}">This computer works now for <b>${escapeHtml(current)}</b>. It will stop.</p>` : ""}
<p>Allow it only if you opened this from your own Qualnexa.</p>
<div class="row"><button id="allow" disabled>Allow</button><button id="deny">Cancel</button></div></div>
<p id="state" role="status"></p>
</main>
<script nonce="${nonce}">
const given = new URLSearchParams(location.hash.slice(1)), $ = (id) => document.getElementById(id);
let server = "";
try { server = new URL(given.get("server")).origin; } catch {}
const code = given.get("code") || "";
history.replaceState(null, "", location.pathname);
const say = (text, kind = "") => { $("state").textContent = text; $("state").className = kind; };
if (!/^https?:/.test(server) || !code) { $("ask").hidden = true; say("Open this from your published Qualnexa: Projects → Add project → Connect this computer."); }
else {
  $("address").textContent = server;
  if ($("current")?.dataset.server === server) $("current").hidden = true;
  // Not under a double click that was meant for another page.
  setTimeout(() => { $("allow").disabled = false; }, 800);
}
// The same tab, asked again.
addEventListener("hashchange", () => location.reload());
$("deny").onclick = () => { $("ask").hidden = true; say("Nothing was connected. You can close this tab."); };
$("allow").onclick = async () => {
  $("allow").disabled = $("deny").disabled = true;
  say("Connecting…");
  try {
    const answer = await fetch(location.pathname, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ server, code }) });
    const body = await answer.json();
    if (!answer.ok) throw new Error(body.message);
    $("ask").hidden = true;
    say(body.name + " is connected. Go back to the Qualnexa tab to choose your folder; you can close this one.", "good");
  } catch (error) {
    say((error.message || "It could not be connected.") + " Go back to the Qualnexa tab and press Connect again.", "bad");
  }
};
</script></body></html>`;
}

/**
 * A local Qualnexa asks the person at this computer whether a published one
 * may run tests on it. Never register it on a published one.
 */
export async function thisComputerRoutes(app: FastifyInstance, computer: ThisComputer = { connectTo, keepRunning }): Promise<void> {
  app.get(CONNECT_PATH, async (request, reply) => {
    if (!isFromHere(request)) return reply.code(403).send({ message: "Open this on the computer where Qualnexa runs." });
    const nonce = randomBytes(16).toString("base64");
    const { server, token } = readConfig();
    return reply.type("text/html; charset=utf-8").headers({
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store", "Cross-Origin-Opener-Policy": "same-origin",
    }).send(page(nonce, token ? server : undefined));
  });

  let connecting = false;
  app.post(CONNECT_PATH, async (request, reply) => {
    // Only the page above: a browser always says where a request comes from.
    if (!isFromHere(request) || request.headers.origin !== `http://${request.headers.host}`) return reply.code(403).send({ message: "Request refused: unknown origin." });
    const parsed = z.object({ server: z.string().max(300), code: z.string().min(1).max(40) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "The address or the code is missing." });
    if (connecting) return reply.code(409).send({ message: "It is already connecting." });

    connecting = true;
    try {
      const { name } = await computer.connectTo(parsed.data.server, parsed.data.code);
      await computer.keepRunning();
      return { name };
    } catch (error) {
      request.log.warn({ reason: messageOf(error) }, "this computer could not be connected");
      return await reply.code(400).send({ message: messageOf(error) });
    } finally {
      connecting = false;
    }
  });
}
