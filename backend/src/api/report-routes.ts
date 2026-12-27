import {
  workspaceOf,
} from "./auth-guard.js";

import type { FastifyInstance, FastifyReply } from "fastify";

import { getExecutionJob, getExecutionJobOfAnySpace } from "../core/execution/execution-store.js";
import { createReportPass, readReportPass } from "../core/reports/report-access.js";
import { openReportFile, reportStart } from "../core/reports/report-files.js";
import { MAX_PAGE_BYTES, readWithin } from "../results/report-archive.js";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8", map: "application/json; charset=utf-8", txt: "text/plain; charset=utf-8", log: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", xml: "text/xml; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon",
  webm: "video/webm", mp4: "video/mp4", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", eot: "application/vnd.ms-fontobject", pdf: "application/pdf", zip: "application/zip",
};

/** Public libraries that report tools link to instead of including them: ExtentReports, Bootstrap, jQuery, charts and fonts. */
const LIBRARIES = [
  "cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com", "code.jquery.com", "ajax.googleapis.com",
  "stackpath.bootstrapcdn.com", "maxcdn.bootstrapcdn.com", "netdna.bootstrapcdn.com", "use.fontawesome.com",
  "fonts.googleapis.com", "fonts.gstatic.com", "www.gstatic.com",
  "cdn.datatables.net", "code.highcharts.com", "cdn.plot.ly",
].map((host) => `https://${host}`).join(" ");

/**
 * A report is a page Qualnexa did not write. `sandbox` without
 * `allow-same-origin` gives it an origin of its own: its scripts run, but
 * they cannot use the session, the API or the storage of Qualnexa. It takes
 * styles, scripts, fonts and images from the public libraries, and cannot
 * send requests to any other place.
 */
export const POLICY = [
  "sandbox allow-scripts allow-popups allow-modals allow-downloads",
  "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'",
  ...["script-src", "style-src"].map((kind) => `${kind} 'self' data: blob: 'unsafe-inline' 'unsafe-eval' ${LIBRARIES}`),
  ...["font-src", "img-src"].map((kind) => `${kind} 'self' data: blob: ${LIBRARIES}`),
  "connect-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Without an origin the browser refuses storage and many reports stop there: they get one in memory. */
const STORAGE = `<script>(function(){function s(){var m={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}}["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){Object.defineProperty(window,n,{value:s(),configurable:true})}});try{document.cookie}catch(e){Object.defineProperty(document,"cookie",{value:"",writable:true,configurable:true})}})()</script>`;

export function withStorage(html: string): string {
  const head = /<head(\s[^>]*)?>/i.exec(html) ?? /<html(\s[^>]*)?>/i.exec(html) ?? /<!doctype[^>]*>/i.exec(html);
  const at = head ? head.index + head[0].length : 0;
  return html.slice(0, at) + STORAGE + html.slice(at);
}

function message(reply: FastifyReply, code: number, title: string, text: string): FastifyReply {
  return reply.code(code).type("text/html; charset=utf-8").header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'").send(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:16px/1.6 system-ui;max-width:34rem;margin:18vh auto;padding:0 1.5rem;color:#111b2a"><h1 style="font-size:1.4rem">${title}</h1><p>${text}</p></body></html>`);
}

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  // With a session: gives a pass and goes to the first page of the report.
  app.get("/api/executions/jobs/:id/artifacts/:index/view", async (request, reply) => {
    const { id, index } = request.params as { id: string; index: string };
    const job = await getExecutionJob(workspaceOf(request), id);
    if (!job) return message(reply, 404, "Run not found", "It may have been removed, or the link is incomplete.");
    if (job.filesExpiredAt) return message(reply, 404, "Report deleted", "The files of this run were deleted for their age. Its results are still in Qualnexa.");

    const start = /^\d{1,4}$/.test(index) ? await reportStart(job, Number(index)) : undefined;
    if (!start) return message(reply, 404, "No HTML report", "This file does not contain a report that can be opened. You can download it from the run.");

    const path = start.split("/").map(encodeURIComponent).join("/");
    return reply.header("Cache-Control", "no-store").redirect(`/api/reports/${job.id}/${createReportPass(job.id, Number(index))}/${path}`);
  });

  // Without a session: the pass is the permission, for this report only.
  app.get("/api/reports/:id/:pass/*", async (request, reply) => {
    const { id, pass, "*": path } = request.params as { id: string; pass: string; "*": string };
    const access = readReportPass(id, pass);
    if (!access) return message(reply, 404, "Report not found", "The link is incomplete. Open the report from its run in Qualnexa.");
    if (access.expired) return reply.redirect(`/api/executions/jobs/${encodeURIComponent(id)}/artifacts/${access.index}/view`);

    const job = await getExecutionJobOfAnySpace(id);
    const file = job && await openReportFile(job, access.index, path === "" || path.endsWith("/") ? `${path}index.html` : path);
    if (!file) return message(reply, 404, "Not in the report", "The report does not contain this file.");

    const extension = /\.([a-z0-9]+)$/i.exec(path || "index.html")?.[1]?.toLowerCase() ?? (path.endsWith("/") ? "html" : "");
    const type = TYPES[extension] ?? "application/octet-stream";

    reply.headers({
      "Content-Type": type,
      "Content-Security-Policy": POLICY,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      // Its own files are another origin for it; without a pass nobody gets here.
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "private, max-age=3600",
    });
    // Reports show some of their pages inside others.
    reply.removeHeader("X-Frame-Options");

    if (!type.startsWith("text/html")) return reply.send(file.stream);
    try {
      return await reply.send(withStorage((await readWithin(file.stream, MAX_PAGE_BYTES)).toString("utf8")));
    } catch {
      return message(reply, 413, "Page too large", "Download the report from its run to open it on your computer.");
    }
  });
}
