import { getRunner } from "../core/runners/runner-store.js";
import { note } from "./security-routes.js";
import { createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { artifactsDirectoryFor } from "../config/artifacts-dir.js";
import type { ExecutionArtifact } from "../core/execution/model.js";
import { TOOL_VERSION } from "../core/project/tool-versions.js";
import { DEVICE_PROTOCOL, HEARTBEAT_MS, MAX_FOUND, MAX_RESULT_BYTES, MAX_RESULT_FILES, NEXT_WAIT_MS, RUNNER_PROTOCOL, type RunnerResult, type SharedProject } from "../core/runners/protocol.js";
import type { RunnerService } from "../core/runners/runner-service.js";
import type { Runner } from "../core/runners/runner-store.js";
import { withKarateDetails } from "../results/karate-report.js";
import { inspectReportArchive, type PublishedReport } from "../results/report-archive.js";
import { requireRoomForComputer, requireRoomForProject } from "../core/workspaces/limits.js";
import { requireAdmin, workspaceOf } from "./auth-guard.js";
import { RateLimiter } from "./auth-routes.js";
import { clientIp } from "./hosted-guard.js";
import { safeName } from "./ingest-routes.js";

const MB = 1024 * 1024;
const text = (max: number) => z.string().max(max);
const words = z.array(text(500)).max(5_000);
const amount = z.number().finite().nonnegative();
const vocabulary = z.object({ container: text(60), test: text(60), label: text(60) });
const selectors = z.array(z.object({ id: text(60), displayName: text(120), kind: text(60) })).max(20);

/** Only what is listed here is kept of what a computer says. */
const projectSchema = z.object({
  id: z.string().regex(/^[\w-]{1,80}$/),
  name: z.string().trim().min(1).max(120),
  runtimes: z.array(z.object({ type: z.enum(["JAVA", "NODE", "PYTHON", "DOTNET", "OTHER"]), versionConstraint: text(120).optional() })).max(20),
  buildTools: z.array(z.object({ type: text(60), versionConstraint: text(120).optional(), wrapperAvailable: z.boolean() })).max(20),
  frameworks: z.array(z.object({
    id: text(60), displayName: text(120), version: text(120).optional(), capabilities: words, vocabulary, selectors, skippedLabels: words.optional(),
  })).max(20),
  testCatalog: z.object({
    containers: z.array(z.object({
      id: text(1_000), frameworkId: text(60), name: text(1_000), path: text(1_000), vocabulary, labels: words,
      tests: z.array(z.object({ id: text(2_000), name: text(2_000), path: text(1_000), line: z.number().int().nonnegative().optional(), labels: words })).max(20_000),
    })).max(20_000),
    labels: words,
    selectors,
    testCount: z.number().int().nonnegative(),
  }),
  environments: z.array(z.object({ id: text(120), displayName: text(120), isDefault: z.boolean().optional() })).max(200),
  executionProfiles: z.array(z.never()).max(0),
  inspectionStatus: z.enum(["INSPECTED", "PARTIAL", "UNSUPPORTED", "FAILED"]),
  inspectedAt: z.iso.datetime().optional(),
});

const foundSchema = z.array(z.object({ id: z.string().regex(/^[\w-]{1,80}$/), name: text(300), path: text(2_000), frameworks: z.array(text(120)).max(20) })).max(MAX_FOUND);

const folderSchema = z.object({ id: text(80), status: z.enum(["ADDED", "SEVERAL", "CANCELLED", "FAILED"]), projectId: text(80).optional(), message: text(1_000).optional() });

const runtimeType = z.enum(["JAVA", "NODE", "PYTHON", "DOTNET", "OTHER"]);
const answerSchema = z.object({
  id: text(80),
  problem: text(1_000).optional(),
  tools: z.object({
    tools: z.array(z.object({ id: text(60), name: text(60), version: text(60).optional(), found: z.boolean(), prepared: z.boolean().optional() })).max(50),
    runtimes: z.array(z.object({ type: runtimeType, version: text(60), origin: z.enum(["COMPUTER", "QUALNEXA"]), isDefault: z.boolean() })).max(100),
    downloadable: z.partialRecord(runtimeType, z.array(z.string().regex(TOOL_VERSION)).max(20)),
    checkedAt: z.iso.datetime(),
  }).optional(),
  source: z.object({
    path: text(1_000), language: z.enum(["gherkin", "typescript", "javascript", "python", "java", "text"]), startLine: amount, endLine: amount, code: text(500_000),
    background: z.object({ startLine: amount, code: text(100_000) }).optional(),
    examples: z.array(z.object({
      line: amount, name: text(500).optional(), header: z.array(text(5_000)).max(200),
      rows: z.array(z.object({ line: z.number().int().positive().optional(), values: z.array(text(20_000)).max(200) })).max(5_000),
      origin: z.enum(["inline", "file"]), dataFile: text(1_000).optional(), dataFormat: z.enum(["csv", "xlsx"]).optional(), sheet: text(200).optional(), version: text(200),
      // The files of the computer are only read from here.
      editable: z.boolean().transform(() => false),
    })).max(50),
  }).optional(),
});

/** Made by a page of Qualnexa for its Agent to be recognised. */
const requestSchema = z.string().regex(/^[A-Za-z0-9-]{20,64}$/);
const deviceSchema = z.object({
  deviceId: z.uuid(), name: z.string().trim().min(1).max(80), platform: z.string().regex(/^[a-z0-9]{1,20}$/), arch: z.string().regex(/^[a-z0-9_]{1,20}$/),
  agentVersion: text(40), engineVersion: text(40).optional(),
});

const eventsSchema = z.object({
  started: z.object({ at: z.iso.datetime(), command: text(20_000) }).optional(),
  from: z.number().int().nonnegative(),
  entries: z.array(z.object({ stream: z.enum(["stdout", "stderr", "system"]), text: text(50_000) })).max(5_000),
});

const testStatus = z.enum(["PASSED", "FAILED", "SKIPPED", "FLAKY"]);

const resultSchema = z.object({
  status: z.enum(["PASSED", "FAILED", "NO_RESULTS", "ERROR", "CANCELLED", "TIMEOUT"]),
  startedAt: z.iso.datetime().optional(),
  finishedAt: z.iso.datetime().optional(),
  durationMs: amount.optional(),
  exitCode: z.number().int().optional(),
  error: text(20_000).optional(),
  command: text(20_000).optional(),
  result: z.object({
    total: amount, passed: amount, failed: amount, skipped: amount, flaky: amount, durationMs: amount.optional(), source: text(120),
    tests: z.array(z.object({
      id: text(4_000), name: text(4_000), suite: text(4_000), status: testStatus, durationMs: amount.optional(), retries: amount.optional(),
      failureType: text(1_000).optional(), tags: words, failureMessage: text(200_000).optional(), stacktrace: text(200_000).optional(), catalogTestId: text(2_000).optional(),
      steps: z.array(z.object({
        prefix: text(200).optional(), keyword: text(200).optional(), text: text(50_000).optional(), status: testStatus.optional(), durationMs: amount.optional(),
        logSegments: z.array(z.object({ text: z.string().optional(), lang: text(60).optional(), code: z.string().optional() })).optional(),
      })).optional(),
    })),
    failures: z.array(z.object({
      testId: text(4_000), testName: text(4_000), suite: text(4_000), message: text(200_000), stacktrace: text(200_000).optional(),
      category: z.enum(["ASSERTION", "TIMEOUT", "HTTP_ERROR", "NETWORK", "ELEMENT_NOT_FOUND", "ENVIRONMENT", "CONFIGURATION", "TEST_DATA", "RUNTIME", "BUILD", "UNKNOWN"]),
    })),
  }).optional(),
});

/** Computers that run the tests of a published Qualnexa: their management and what they call. */
export async function runnerRoutes(app: FastifyInstance, runners: RunnerService): Promise<void> {
  /** The computers of other spaces do not exist for whoever asks. */
  const ofThisSpace = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!await runners.isOf(workspaceOf(request), (request.params as { id: string }).id)) await reply.code(404).send({ message: "Computer not found." });
  };
  const adminOfIt = { preHandler: [requireAdmin, ofThisSpace] };

  // --- Management, with a session --------------------------------------------------

  app.get<{ Querystring: { revoked?: string } }>("/api/runners", async (request) => runners.list(workspaceOf(request), request.query.revoked === "true"));

  // An Agent asks to be connected; these three are of the page where someone answers.
  const unknownPairing = { code: "unknown_pairing", message: "This request does not exist or is no longer valid. Press Connect again in Qualnexa Agent." };
  const answered = { PENDING: "", AUTHORIZED: "This request was already allowed.", DENIED: "This request was cancelled.", EXPIRED: "This request expired. Press Try Again in Qualnexa Agent." };

  // Asked every second by the page whose button opened the Agent.
  app.post("/api/runners/pairings/find", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = z.object({ request: requestSchema }).safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    return { id: runners.pairings.find(parsed.data.request) };
  });

  app.get<{ Params: { id: string } }>("/api/runners/pairings/:id", { preHandler: requireAdmin }, async (request, reply) =>
    runners.pairings.view(request.params.id) ?? reply.code(404).send(unknownPairing));

  app.post<{ Params: { id: string } }>("/api/runners/pairings/:id/allow", { preHandler: requireAdmin }, async (request, reply) => {
    const allowed = await runners.allowPairing(workspaceOf(request), request.params.id, request.account?.email ?? "");
    if (!allowed) return reply.code(404).send(unknownPairing);
    if (typeof allowed === "string") return reply.code(409).send({ code: `pairing_${allowed.toLowerCase()}`, message: answered[allowed] });
    request.log.info({ computer: allowed.id, by: request.account?.id }, "a computer was allowed");
    await note(request, "COMPUTER_CONNECTED", allowed.name);
    return { id: allowed.id, name: allowed.name };
  });

  app.post<{ Params: { id: string } }>("/api/runners/pairings/:id/deny", { preHandler: requireAdmin }, async (request, reply) => {
    const status = runners.pairings.deny(request.params.id);
    return status ? { status } : reply.code(404).send(unknownPairing);
  });

  app.post("/api/runners/codes", { preHandler: requireAdmin }, async (request, reply) => {
    await requireRoomForComputer(workspaceOf(request));
    return reply.code(201).header("Cache-Control", "no-store").send(runners.createCode(workspaceOf(request), request.account?.email ?? ""));
  });

  app.patch<{ Params: { id: string } }>("/api/runners/:id", adminOfIt, async (request, reply) => {
    const parsed = z.object({ membersCanRun: z.boolean() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "membersCanRun must be true or false." });
    return await runners.allowMembers(workspaceOf(request), request.params.id, parsed.data.membersCanRun) ?? reply.code(404).send({ message: "Computer not found." });
  });

  app.delete<{ Params: { id: string } }>("/api/runners/:id", adminOfIt, async (request, reply) => {
    const runner = await getRunner(workspaceOf(request), request.params.id);
    if (!runner || !await runners.disconnect(workspaceOf(request), runner.id)) return reply.code(404).send({ message: "Computer not found." });
    await note(request, "COMPUTER_DISCONNECTED", runner.name);
    return { ok: true };
  });

  const cannotAsk = { message: "That computer is off or asleep, or no longer offers the project. Turn it on and try again." };

  app.post<{ Params: { id: string } }>("/api/runners/:id/projects", adminOfIt, async (request, reply) => {
    const parsed = z.object({ foundId: text(80) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "Choose a project." });
    await requireRoomForProject(workspaceOf(request));
    return runners.share(request.params.id, parsed.data.foundId) ? reply.code(202).send({ ok: true }) : reply.code(409).send(cannotAsk);
  });

  app.post<{ Params: { id: string } }>("/api/runners/:id/folder", adminOfIt, async (request, reply) => {
    await requireRoomForProject(workspaceOf(request));
    const asked = runners.chooseFolder(request.params.id);
    return "problem" in asked ? reply.code(409).send({ message: asked.problem }) : reply.code(202).send(asked);
  });

  app.get<{ Params: { id: string }; Querystring: { again?: string } }>("/api/runners/:id/tools", { preHandler: ofThisSpace }, async (request, reply) => {
    const { tools, problem } = await runners.toolsOf(request.params.id, request.query.again === "true");
    return tools ?? reply.code(409).send({ message: problem });
  });

  app.delete<{ Params: { id: string; projectId: string } }>("/api/runners/:id/projects/:projectId", adminOfIt, async (request, reply) =>
    await runners.stopSharing(workspaceOf(request), request.params.id, request.params.projectId) ? reply.code(202).send({ ok: true }) : reply.code(409).send(cannotAsk));

  // --- The computer, with its token --------------------------------------------------

  const attempts = new RateLimiter(20, 60_000);
  const invalid = (reply: FastifyReply, error: z.ZodError) => {
    const issue = error.issues[0];
    return reply.code(400).send({ message: `Invalid ${issue?.path.join(".") || "request"}: ${issue?.message ?? "invalid value"}` });
  };

  const tokenOf = (request: FastifyRequest) => /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1] ?? "";

  async function identify(request: FastifyRequest, reply: FastifyReply): Promise<Runner | undefined> {
    const token = tokenOf(request);
    // Unknown tokens are looked up in the database: only a few a minute.
    if (!runners.knows(token) && !attempts.allow(clientIp(request))) {
      await reply.code(429).header("Retry-After", "60").send({ code: "rate_limited", message: "Too many attempts. Try again in a minute." });
      return undefined;
    }
    const runner = await runners.authenticate(token);
    if (!runner) await reply.code(401).send({ code: "unknown_computer", message: "This computer is not connected to Qualnexa." });
    return runner;
  }

  app.post("/api/runner/v1/connect", async (request, reply) => {
    if (!attempts.allow(clientIp(request))) return reply.code(429).header("Retry-After", "60").send({ code: "rate_limited", message: "Too many attempts. Try again in a minute." });
    const parsed = z.object({
      code: z.string().min(1).max(40), name: z.string().trim().min(1).max(80), platform: z.string().regex(/^[a-z0-9]{1,20}$/), earlierToken: text(200).optional(),
    }).safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);

    const answer = await runners.connect(parsed.data);
    return answer
      ? reply.code(201).header("Cache-Control", "no-store").send(answer)
      : reply.code(400).send({ code: "invalid_code", message: "The code is not valid or has expired. Ask for a new one in Settings → Computers." });
  });

  // Without a token yet: only its hash is sent, and it opens nothing until someone allows it.
  app.post("/api/runner/v1/pairings", { bodyLimit: 10_000 }, async (request, reply) => {
    if (!attempts.allow(clientIp(request))) return reply.code(429).header("Retry-After", "60").send({ code: "rate_limited", message: "Too many attempts. Try again in a minute." });
    const parsed = deviceSchema.extend({ prefix: z.string().regex(/^[0-9a-f]{12}$/), hash: z.string().regex(/^[0-9a-f]{64}$/), request: requestSchema.optional() }).safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const created = runners.pairings.create(parsed.data);
    return created ? reply.code(201).header("Cache-Control", "no-store").send(created) : reply.code(503).send({ code: "busy", message: "Qualnexa has too many requests. Try again in a few minutes." });
  });

  // Asked every few seconds while someone decides: it only looks in the memory.
  app.post<{ Params: { id: string } }>("/api/runner/v1/pairings/:id/status", async (request, reply) => {
    const status = runners.pairings.stateFor(request.params.id, tokenOf(request));
    return status ? { status } : reply.code(404).send(unknownPairing);
  });

  app.post<{ Params: { id: string } }>("/api/runner/v1/pairings/:id/cancel", async (request) => {
    runners.pairings.cancel(request.params.id, tokenOf(request));
    return { ok: true };
  });

  app.post("/api/runner/v1/heartbeat", { bodyLimit: 10_000 }, async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const parsed = deviceSchema.extend({ protocol: z.number().int().positive(), engine: z.enum(["STARTING", "READY", "ERROR"]), at: z.iso.datetime() }).safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    if (!await runners.heartbeat(runner, parsed.data)) return reply.code(403).send({ code: "another_device", message: "This credential is of another computer." });
    if (parsed.data.protocol !== DEVICE_PROTOCOL) return reply.code(426).send({ code: "unsupported_version", message: "Update Qualnexa Agent: this version is not supported." });
    return { status: "ONLINE", nextMs: HEARTBEAT_MS };
  });

  app.post("/api/runner/v1/goodbye", async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    await runners.goodbye(runner);
    return { ok: true };
  });

  app.post("/api/runner/v1/projects", { bodyLimit: 20 * MB }, async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const parsed = z.object({ projects: z.array(projectSchema).max(100), found: foundSchema.default([]) }).safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    await runners.syncProjects(runner, parsed.data.projects as SharedProject[], parsed.data.found);
    return { ok: true };
  });

  app.post("/api/runner/v1/next", async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const gone = new AbortController();
    reply.raw.once("close", () => gone.abort());
    // It may have left while it was being identified.
    if (reply.raw.destroyed) gone.abort();
    const { data } = z.object({ protocol: z.number().int().positive() }).safeParse(request.body);
    const { task, change } = await runners.next(runner, NEXT_WAIT_MS, gone.signal, Math.min(data?.protocol ?? 1, RUNNER_PROTOCOL));
    return { task: task ?? null, change };
  });

  app.post("/api/runner/v1/folder", async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const parsed = folderSchema.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    runners.folderChosen(runner, parsed.data);
    return { ok: true };
  });

  app.post("/api/runner/v1/answers", { bodyLimit: 2 * MB }, async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const parsed = answerSchema.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    runners.answered(runner, parsed.data);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/runner/v1/executions/:id/events", { bodyLimit: 5 * MB }, async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const parsed = eventsSchema.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    return runners.events(runner, request.params.id, parsed.data);
  });

  app.post<{ Params: { id: string } }>("/api/runner/v1/executions/:id/result", async (request, reply) => {
    const runner = await identify(request, reply);
    if (!runner) return reply;
    const { id } = request.params;
    // Already closed (stopped here, or reported before): there is nothing to keep.
    if (!runners.awaits(runner, id)) return { accepted: false };
    if (!request.isMultipart()) return reply.code(415).send({ message: "Send multipart/form-data." });

    const directory = artifactsDirectoryFor(id);
    const artifacts: ExecutionArtifact[] = [];
    const used = new Set<string>();
    const karate: PublishedReport["karate"] = [];
    let report: unknown;
    let bytes = 0;

    const fail = async (code: number, message: string) => {
      await rm(directory, { recursive: true, force: true });
      return reply.code(code).send({ message });
    };

    // An earlier attempt may have been cut half way.
    await rm(directory, { recursive: true, force: true });

    try {
      for await (const part of request.parts({ limits: { fileSize: MAX_RESULT_BYTES, files: MAX_RESULT_FILES, fields: 1, fieldSize: 30 * MB } })) {
        if (part.type === "field") {
          if (part.fieldname === "report" && typeof part.value === "string") report = JSON.parse(part.value);
          continue;
        }
        await mkdir(directory, { recursive: true });
        const name = safeName(part.filename || "file", artifacts.length + 1, used);
        const file = join(directory, name);
        await pipeline(part.file, createWriteStream(file));
        const { size } = await stat(file);
        bytes += size;
        if (part.file.truncated || bytes > MAX_RESULT_BYTES) return await fail(413, `The files exceed ${MAX_RESULT_BYTES / MB} MB.`);
        const archive = /\.zip$/i.test(name) ? await inspectReportArchive(file) : undefined;
        karate.push(...archive?.karate ?? []);
        artifacts.push({ name, relativePath: name, sizeBytes: size, ...(archive?.hasReport ? { hasReport: true } : {}) });
      }
    } catch (error) {
      request.log.warn({ err: error }, "result of a computer could not be read");
      return await fail(400, "The result could not be read.");
    }

    const parsed = resultSchema.safeParse(report);
    if (!parsed.success) {
      await rm(directory, { recursive: true, force: true });
      return invalid(reply, parsed.error);
    }
    const finished = parsed.data as RunnerResult;
    if (finished.result) finished.result = withKarateDetails(finished.result, karate);
    return { accepted: await runners.finish(runner, id, finished, artifacts) !== undefined };
  });

  app.addHook("preClose", async () => {
    runners.releaseAll();
    await runners.saveLastSeen(true).catch((error: unknown) => app.log.warn({ err: error }, "when the computers were last seen could not be saved"));
  });
}
