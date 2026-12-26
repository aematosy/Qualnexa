import type {
  FastifyInstance,
  FastifyReply,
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
  z.object({ kind: z.literal("flaky"), days: periodSchema.default(14), tzOffsetMinutes: z.number().int().min(-840).max(840).default(0) }),
  z.object({ kind: z.literal("briefing"), days: periodSchema.default(14), tzOffsetMinutes: z.number().int().min(-840).max(840).default(0) }),
]);

const latestSchema = z.object({
  kind: z.enum(["execution", "flaky", "briefing"]),
  subjects: z.string().min(1).transform((value) => value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 200)),
});

const askSchema = z.object({ message: z.string().min(1).max(4_000) });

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

  app.get("/api/ai/status", async () => service.status());

  app.post("/api/ai/analyses", async (request, reply) => {
    const parsed = startSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Invalid analysis request." });
    }

    try {
      const body = parsed.data;
      const record = body.kind === "execution"
        ? await service.startExecutionTriage(body.executionId)
        : body.kind === "flaky"
          ? await service.startFlakyAnalysis(body.days, body.tzOffsetMinutes)
          : await service.startBriefing(body.days, body.tzOffsetMinutes);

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

    return service.latest(parsed.data.kind, parsed.data.subjects);
  });

  app.get("/api/ai/analyses/:id", async (request, reply) => {
    try {
      return await service.getAnalysis((request.params as { id: string }).id);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get("/api/ai/conversations", async () => service.listConversations());

  app.get("/api/ai/conversations/:id", async (request, reply) => {
    try {
      return strip(await service.getConversation((request.params as { id: string }).id));
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post("/api/ai/conversations", async (request, reply) => {
    const parsed = askSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "message is required (max 4000 characters)." });

    try {
      return reply.code(202).send(strip(await service.ask(parsed.data.message)));
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post("/api/ai/conversations/:id/messages", async (request, reply) => {
    const parsed = askSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "message is required (max 4000 characters)." });

    try {
      return reply.code(202).send(strip(await service.ask(parsed.data.message, (request.params as { id: string }).id)));
    } catch (error) {
      return fail(reply, error);
    }
  });
}

/** The provider-level history stays on the server. */
function strip<T extends { messages?: unknown }>(conversation: T): Omit<T, "messages"> {
  const { messages: _messages, ...rest } = conversation;
  return rest;
}
