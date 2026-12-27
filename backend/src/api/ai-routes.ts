import {
  workspaceOf,
} from "./auth-guard.js";

import {
  PassThrough,
} from "node:stream";

import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";

import {
  z,
} from "zod";

import {
  AiNotConfiguredError,
  AiNotFoundError,
  AiRequestError,
  type AiService,
} from "../core/ai/ai-service.js";

import {
  DASHBOARD_PERIODS,
} from "../core/analytics/dashboard-analytics.js";

const periodSchema = z.coerce.number().int().refine(
  (value): value is (typeof DASHBOARD_PERIODS)[number] => (DASHBOARD_PERIODS as readonly number[]).includes(value),
  { message: "days must be 7, 14 or 30" },
);

const startSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("execution"), executionId: z.string().min(1) }),
  z.object({ kind: z.literal("flaky"), projectId: z.string().min(1).max(200), days: periodSchema.default(14), tzOffsetMinutes: z.number().int().min(-840).max(840).default(0) }),
  z.object({ kind: z.literal("briefing"), projectId: z.string().min(1).max(200), days: periodSchema.default(14), tzOffsetMinutes: z.number().int().min(-840).max(840).default(0) }),
]);

const latestSchema = z.object({
  kind: z.enum(["execution", "flaky", "briefing"]),
  subjects: z.string().min(1).transform((value) => value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 200)),
});

const askSchema = z.object({
  message: z.string().min(1).max(4_000),
  provider: z.string().max(40).optional(),
  executionId: z.string().min(1).max(100).optional(),
});

const LIVE_EVERY_MS = 60;

function fail(reply: FastifyReply, error: unknown) {
  if (error instanceof AiNotConfiguredError) {
    return reply.code(503).send({ code: "AI_NOT_CONFIGURED", message: error.message });
  }
  if (error instanceof AiNotFoundError) {
    return reply.code(404).send({ message: error.message });
  }
  if (error instanceof AiRequestError) {
    return reply.code(422).send({ message: error.message });
  }
  throw error;
}

/** AI Insights: provider status, background analyses and the assistant. */
export async function aiRoutes(
  app: FastifyInstance,
  service: AiService,
): Promise<void> {

  app.get("/api/ai/status", async (request) => service.status(workspaceOf(request)));

  app.post("/api/ai/analyses", async (request, reply) => {
    const parsed = startSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Invalid analysis request." });
    }

    try {
      const body = parsed.data;
      const record = body.kind === "execution"
        ? await service.startExecutionTriage(workspaceOf(request), body.executionId)
        : body.kind === "flaky"
          ? await service.startFlakyAnalysis(workspaceOf(request), body.projectId, body.days, body.tzOffsetMinutes)
          : await service.startBriefing(workspaceOf(request), body.projectId, body.days, body.tzOffsetMinutes);

      return reply.code(202).send(record);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get("/api/ai/analyses/latest", async (request, reply) => {
    const parsed = latestSchema.safeParse(request.query);

    if (!parsed.success) {
      return reply.code(400).send({ message: "kind and subjects are required." });
    }

    return service.latest(workspaceOf(request), parsed.data.kind, parsed.data.subjects);
  });

  app.get("/api/ai/analyses/:id", async (request, reply) => {
    try {
      return await service.getAnalysis(workspaceOf(request), (request.params as { id: string }).id);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get("/api/ai/analyst", async (request) => service.analyst(workspaceOf(request)));

  app.get("/api/ai/choices", async (request) => service.choices(workspaceOf(request)));

  app.get("/api/ai/conversations", async (request) => service.listConversations(workspaceOf(request), request.account?.id));

  const conversationRoute = "/api/ai/conversations/:id";
  const idOf = (request: FastifyRequest) => (request.params as { id: string }).id;

  app.get(conversationRoute, async (request, reply) => {
    try {
      return strip(await service.getConversation(workspaceOf(request), idOf(request), request.account?.id));
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete(conversationRoute, async (request, reply) => {
    try {
      await service.deleteConversation(workspaceOf(request), idOf(request), request.account?.id);
      return reply.code(204).send();
    } catch (error) {
      return fail(reply, error);
    }
  });

  const ask = async (request: FastifyRequest, reply: FastifyReply, conversationId?: string) => {
    const parsed = askSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "message is required (max 4000 characters)." });
    const { message, ...options } = parsed.data;

    try {
      return reply.code(202).send(strip(await service.ask(workspaceOf(request), message, { ...options, conversationId, owner: request.account?.id })));
    } catch (error) {
      return fail(reply, error);
    }
  };

  app.post("/api/ai/conversations", (request, reply) => ask(request, reply));
  app.post(`${conversationRoute}/messages`, (request, reply) => ask(request, reply, idOf(request)));

  app.post(`${conversationRoute}/stop`, async (request, reply) => {
    try {
      await service.stop(workspaceOf(request), idOf(request), request.account?.id);
      return reply.code(204).send();
    } catch (error) {
      return fail(reply, error);
    }
  });

  // The answer while it is written: its steps and each new piece of text.
  app.get(`${conversationRoute}/live`, async (request, reply) => {
    const id = idOf(request);
    try {
      await service.getConversation(workspaceOf(request), id, request.account?.id);
    } catch (error) {
      return fail(reply, error);
    }

    const stream = new PassThrough();
    const send = (event: string, data: unknown) => stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    let sent = "";
    let steps = -1;
    let timer: NodeJS.Timeout | undefined;

    const flush = () => {
      timer = undefined;
      const live = service.live(id);
      if (!live) {
        send("done", {});
        close();
        return;
      }
      if (live.turn.steps.length !== steps) {
        steps = live.turn.steps.length;
        send("steps", live.turn.steps);
      }
      if (live.draft !== sent) {
        // The first piece of a connection carries all of it: the browser may be coming back.
        const more = sent !== "" && live.draft.startsWith(sent);
        send("text", { text: more ? live.draft.slice(sent.length) : live.draft, ...(more ? {} : { restart: true }) });
        sent = live.draft;
      }
    };
    const stopWatching = service.watch(id, () => { timer ??= setTimeout(flush, LIVE_EVERY_MS); });
    // Proxies close what stays silent.
    const alive = setInterval(() => stream.write(": \n\n"), 20_000);
    const close = () => {
      clearTimeout(timer);
      clearInterval(alive);
      stopWatching?.();
      stream.end();
    };
    request.raw.on("close", close);
    flush();

    return reply.type("text/event-stream; charset=utf-8").header("Cache-Control", "no-store").header("X-Accel-Buffering", "no").send(stream);
  });
}

/** The provider-level history stays on the server. */
function strip<T extends { messages?: unknown; owner?: unknown }>(conversation: T): Omit<T, "messages" | "owner"> {
  const { messages: _messages, owner: _owner, ...rest } = conversation;
  return rest;
}
