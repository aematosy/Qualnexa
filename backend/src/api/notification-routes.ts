import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";

import {
  INITIAL_WORKSPACE,
  type WorkspaceId,
} from "../core/workspaces/workspace.js";

import {
  listAccounts,
} from "../core/accounts/account-store.js";

import {
  z,
} from "zod";

import {
  deleteChannel,
  deleteRule,
  getChannel,
  getRule,
  listChannels,
  listDeliveries,
  listRules,
  saveChannel,
  saveRule,
  viewOf,
} from "../core/notifications/notification-store.js";

import {
  NOTIFICATION_EVENTS,
  NotificationError,
} from "../core/notifications/model.js";

import {
  assertWebhookAllowed,
} from "../core/notifications/webhook-policy.js";

import {
  NotificationService,
} from "../core/notifications/notification-service.js";

import {
  requireAdmin,
  workspaceOf,
} from "./auth-guard.js";

const EMAIL = z.string().trim().toLowerCase().email().max(254);

const channelSchema = z.object({
  type: z.enum(["SLACK", "TEAMS", "EMAIL"]),
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean().default(true),
  url: z.string().trim().min(1).max(2_000).optional(),
  recipients: z.array(EMAIL).min(1).max(20).optional(),
});

const channelPatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
  url: z.string().trim().min(1).max(2_000).optional(),
  recipients: z.array(EMAIL).min(1).max(20).optional(),
});

const ruleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean().default(true),
  events: z.array(z.enum(NOTIFICATION_EVENTS as [string, ...string[]])).min(1, "Choose at least one event."),
  filters: z.object({
    projectIds: z.array(z.string().min(1)).max(100).default([]),
    environments: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
    branches: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
    origins: z.array(z.enum(["LOCAL", "CI"])).max(2).default([]),
  }).default({ projectIds: [], environments: [], branches: [], origins: [] }),
  passRateThreshold: z.number().min(0.01).max(1).nullable().default(null),
  channelIds: z.array(z.string().min(1)).min(1, "Choose at least one channel."),
  includeAi: z.boolean().default(false),
}).refine((rule) => !rule.events.includes("PASS_RATE_DROP") || rule.passRateThreshold !== null, { message: "Set the pass-rate threshold for pass-rate drops." });

function fail(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof NotificationError) return reply.code(error.statusCode).send({ message: error.message });
  throw error;
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".") || "request"}: ${issue.message}` : "Invalid request.";
}

const ONLY_YOUR_PEOPLE = { message: "These emails leave from the address of this Qualnexa: they only go to the people of your space. For others, use Slack or Teams." };

/** The mail service is of whoever installed Qualnexa: other spaces do not write to strangers with it. */
async function mayWriteTo(request: FastifyRequest, recipients: string[]): Promise<boolean> {
  const workspace = workspaceOf(request);
  if (workspace === INITIAL_WORKSPACE) return true;
  const people = new Set((await listAccounts(workspace)).filter((account) => account.verified).map((account) => account.email));
  return recipients.every((recipient) => people.has(recipient));
}

/** Notification channels, rules and delivery history (ADMIN only). */
export async function notificationRoutes(app: FastifyInstance, service: NotificationService): Promise<void> {
  const admin = { preHandler: requireAdmin };

  app.get("/api/notifications/channels", admin, async (request) => (await listChannels(workspaceOf(request))).map(viewOf));

  app.post("/api/notifications/channels", admin, async (request, reply) => {
    const parsed = channelSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: firstIssue(parsed.error) });
    const input = parsed.data;

    try {
      if (input.type === "EMAIL") {
        if (!input.recipients) return reply.code(400).send({ message: "Add at least one recipient." });
        if (!await mayWriteTo(request, input.recipients)) return reply.code(400).send(ONLY_YOUR_PEOPLE);
        return reply.code(201).send(viewOf(await saveChannel(workspaceOf(request), { type: "EMAIL", name: input.name, enabled: input.enabled, recipients: input.recipients }, request.account?.email ?? "admin")));
      }
      if (!input.url) return reply.code(400).send({ message: "Paste the webhook URL." });
      const url = assertWebhookAllowed(input.type, input.url, await NotificationService.allowAnyHost());
      return reply.code(201).send(viewOf(await saveChannel(workspaceOf(request), { type: input.type, name: input.name, enabled: input.enabled, url }, request.account?.email ?? "admin")));
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.patch("/api/notifications/channels/:id", admin, async (request, reply) => {
    const current = await getChannel(workspaceOf(request), (request.params as { id: string }).id);
    if (!current) return reply.code(404).send({ message: "Channel not found." });
    const parsed = channelPatchSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: firstIssue(parsed.error) });
    if (parsed.data.recipients && !await mayWriteTo(request, parsed.data.recipients)) return reply.code(400).send(ONLY_YOUR_PEOPLE);

    try {
      const url = parsed.data.url && current.type !== "EMAIL" ? assertWebhookAllowed(current.type, parsed.data.url, await NotificationService.allowAnyHost()) : undefined;
      return viewOf(await saveChannel(workspaceOf(request), {
        id: current.id,
        type: current.type,
        name: parsed.data.name ?? current.name,
        enabled: parsed.data.enabled ?? current.enabled,
        url,
        recipients: current.type === "EMAIL" ? parsed.data.recipients ?? current.recipients : undefined,
      }, request.account?.email ?? "admin"));
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete("/api/notifications/channels/:id", admin, async (request, reply) => {
    if (!await deleteChannel(workspaceOf(request), (request.params as { id: string }).id)) return reply.code(404).send({ message: "Channel not found." });
    return { ok: true };
  });

  app.post("/api/notifications/channels/:id/test", admin, async (request, reply) => {
    try {
      const delivery = await service.testChannel(workspaceOf(request), (request.params as { id: string }).id);
      return reply.code(delivery.status === "SENT" ? 200 : 502).send(delivery);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get("/api/notifications/rules", admin, async (request) => listRules(workspaceOf(request)));

  const saveRuleFrom = async (workspace: WorkspaceId, body: unknown, reply: FastifyReply, by: string, id?: string) => {
    const parsed = ruleSchema.safeParse(body);
    if (!parsed.success) return reply.code(400).send({ message: firstIssue(parsed.error) });
    const known = new Set((await listChannels(workspace)).map((channel) => channel.id));
    if (parsed.data.channelIds.some((channelId) => !known.has(channelId))) return reply.code(400).send({ message: "One of the channels does not exist." });
    const rule = await saveRule(workspace, { ...parsed.data, id, events: parsed.data.events as never }, by);
    return reply.code(id ? 200 : 201).send(rule);
  };

  app.post("/api/notifications/rules", admin, async (request, reply) => saveRuleFrom(workspaceOf(request), request.body, reply, request.account?.email ?? "admin"));

  app.patch("/api/notifications/rules/:id", admin, async (request, reply) => {
    const current = await getRule(workspaceOf(request), (request.params as { id: string }).id);
    if (!current) return reply.code(404).send({ message: "Rule not found." });
    return saveRuleFrom(workspaceOf(request), { ...current, ...(request.body as object) }, reply, request.account?.email ?? "admin", current.id);
  });

  app.delete("/api/notifications/rules/:id", admin, async (request, reply) => {
    if (!await deleteRule(workspaceOf(request), (request.params as { id: string }).id)) return reply.code(404).send({ message: "Rule not found." });
    return { ok: true };
  });

  app.get("/api/notifications/deliveries", admin, async (request, reply) => {
    const query = z.object({
      status: z.enum(["SENT", "FAILED", "SUPPRESSED", "SKIPPED"]).optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ message: firstIssue(query.error) });
    return listDeliveries(workspaceOf(request), query.data);
  });
}
