import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

export const WEB_DIRECTORY = fileURLToPath(new URL("../../../frontend/dist", import.meta.url));

/** The page only loads its own code; the inline script it contains is allowed by its hash. */
function contentPolicy(page: string): string {
  const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((match) => `'sha256-${createHash("sha256").update(match[1] ?? "").digest("base64")}'`);

  return [
    "default-src 'self'",
    ["script-src 'self'", ...inline].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Serves the built frontend from the same address as the API, for the internet. */
export async function webRoutes(app: FastifyInstance, directory: string = WEB_DIRECTORY): Promise<void> {
  const file = join(directory, "index.html");
  if (!existsSync(file)) throw new Error("The web is not built: run `npm run build` first.");

  // Tells the interface what this server offers without asking for it.
  const page = readFileSync(file, "utf8").replace("<head>", "<head>\n    <meta name=\"qualnexa-mode\" content=\"hosted\" />");
  const policy = contentPolicy(page);

  app.addHook("onRequest", async (_request, reply) => {
    void reply.headers({
      "Content-Security-Policy": policy,
      "Strict-Transport-Security": "max-age=31536000",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
  });

  // Answers of the API are of one person: no cache may keep them.
  app.addHook("onSend", async (request, reply) => {
    if (request.url.startsWith("/api/") && !reply.hasHeader("Cache-Control")) void reply.header("Cache-Control", "no-store");
  });

  await app.register(fastifyStatic, { root: directory, index: false, wildcard: false, cacheControl: false, setHeaders: (response, path) => {
    // Built files carry a hash in their name.
    void response.header("Cache-Control", /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
  }, globIgnore: ["index.html"] });

  app.get("/", async (_request, reply) => reply.type("text/html; charset=utf-8").header("Cache-Control", "no-cache").send(page));

  app.setNotFoundHandler((request, reply) => {
    // Screens live after the #, so any other page address is a mistyped one.
    if (request.method === "GET" && !request.url.startsWith("/api") && request.headers.accept?.includes("text/html")) return reply.redirect("/");
    return reply.code(404).send({ code: "not_found", message: "Not found." });
  });
}
