import {
  randomUUID,
} from "node:crypto";

import {
  all,
  one,
  run,
  transaction,
} from "../../infrastructure/persistence/database.js";

import {
  decryptSecret,
  encryptSecret,
} from "../settings/secret-box.js";

import {
  webhookHint,
} from "./webhook-policy.js";

import type {
  ChannelTarget,
  ChannelType,
  ChannelView,
  DeliveryKind,
  DeliveryRecord,
  DeliveryStatus,
  NotificationEvent,
  NotificationRule,
  RuleFilters,
} from "./model.js";

const KEEP_DELIVERIES = 2_000;

interface ChannelRow { id: string; type: ChannelType; name: string; config: string; enabled: number; created_at: string; updated_at: string }
interface RuleRow { id: string; name: string; enabled: number; events: string; filters: string; pass_rate_threshold: number | null; channel_ids: string; include_ai: number; created_at: string; updated_at: string }
interface DeliveryRow { id: string; rule_id: string | null; channel_id: string; event: string; kind: DeliveryKind; project_id: string | null; execution_id: string | null; dedup_key: string | null; status: DeliveryStatus; attempts: number; error: string | null; summary: string; created_at: string; sent_at: string | null }

interface StoredConfig { url?: string | undefined; recipients?: string[] | undefined }

function target(row: ChannelRow): ChannelTarget {
  const config = JSON.parse(row.config) as StoredConfig;
  const url = config.url ? decryptSecret(config.url) : undefined;
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    enabled: Boolean(row.enabled),
    hint: url ? webhookHint(url) : row.type === "EMAIL" ? undefined : "unreadable: enter the URL again",
    recipients: config.recipients,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    url,
  };
}

/** Strips the URL: what may leave the backend. */
export function viewOf(channel: ChannelTarget): ChannelView {
  const { url: _url, ...view } = channel;
  return view;
}

export async function listChannels(): Promise<ChannelTarget[]> {
  return (await all<ChannelRow>("SELECT * FROM notification_channels ORDER BY created_at")).map(target);
}

export async function getChannel(id: string): Promise<ChannelTarget | undefined> {
  const row = await one("SELECT * FROM notification_channels WHERE id = ?", id) as ChannelRow | undefined;
  return row ? target(row) : undefined;
}

export async function saveChannel(input: { id?: string; type: ChannelType; name: string; enabled: boolean; url?: string | undefined; recipients?: string[] | undefined }, by: string, now = new Date()): Promise<ChannelTarget> {
  const at = now.toISOString();
  const existing = input.id ? await one("SELECT * FROM notification_channels WHERE id = ?", input.id) as ChannelRow | undefined : undefined;
  const previous = existing ? JSON.parse(existing.config) as StoredConfig : {};
  const config: StoredConfig = input.type === "EMAIL"
    ? { recipients: input.recipients ?? previous.recipients ?? [] }
    : { url: input.url ? encryptSecret(input.url) : previous.url };

  if (existing) {
    await run("UPDATE notification_channels SET name = ?, config = ?, enabled = ?, updated_at = ? WHERE id = ?", input.name, JSON.stringify(config), input.enabled ? 1 : 0, at, existing.id);
    return await getChannel(existing.id) as ChannelTarget;
  }

  const id = randomUUID();
  await run("INSERT INTO notification_channels (id, type, name, config, enabled, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, input.type, input.name, JSON.stringify(config), input.enabled ? 1 : 0, at, at, by);
  return await getChannel(id) as ChannelTarget;
}

export function deleteChannel(id: string): Promise<boolean> {
  return transaction(async () => {
    const removed = await run("DELETE FROM notification_channels WHERE id = ?", id) > 0;
    // Rules keep working with their remaining channels.
    for (const rule of await listRules()) {
      if (rule.channelIds.includes(id)) await saveRule({ ...rule, channelIds: rule.channelIds.filter((channelId) => channelId !== id) }, "system");
    }
    return removed;
  }, "notifications");
}

function rule(row: RuleRow): NotificationRule {
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    events: JSON.parse(row.events) as NotificationEvent[],
    filters: JSON.parse(row.filters) as RuleFilters,
    passRateThreshold: row.pass_rate_threshold,
    channelIds: JSON.parse(row.channel_ids) as string[],
    includeAi: Boolean(row.include_ai),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listRules(): Promise<NotificationRule[]> {
  return (await all<RuleRow>("SELECT * FROM notification_rules ORDER BY created_at")).map(rule);
}

export async function getRule(id: string): Promise<NotificationRule | undefined> {
  const row = await one("SELECT * FROM notification_rules WHERE id = ?", id) as RuleRow | undefined;
  return row ? rule(row) : undefined;
}

export async function saveRule(input: Omit<NotificationRule, "id" | "createdAt" | "updatedAt"> & { id?: string | undefined }, by: string, now = new Date()): Promise<NotificationRule> {
  const at = now.toISOString();
  const values = [input.name, input.enabled ? 1 : 0, JSON.stringify(input.events), JSON.stringify(input.filters), input.passRateThreshold, JSON.stringify(input.channelIds), input.includeAi ? 1 : 0];

  if (input.id && await getRule(input.id)) {
    await run("UPDATE notification_rules SET name = ?, enabled = ?, events = ?, filters = ?, pass_rate_threshold = ?, channel_ids = ?, include_ai = ?, updated_at = ? WHERE id = ?", ...values, at, input.id);
    return await getRule(input.id) as NotificationRule;
  }

  const id = randomUUID();
  await run("INSERT INTO notification_rules (id, name, enabled, events, filters, pass_rate_threshold, channel_ids, include_ai, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, ...values, at, at, by);
  return await getRule(id) as NotificationRule;
}

export async function deleteRule(id: string): Promise<boolean> {
  return await run("DELETE FROM notification_rules WHERE id = ?", id) > 0;
}

export async function recordDelivery(input: Omit<DeliveryRecord, "id" | "createdAt" | "ruleName" | "channelName" | "channelType"> & { dedupKey?: string | undefined }, now = new Date()): Promise<DeliveryRecord> {
  const id = randomUUID();
  await run(`
    INSERT INTO notification_deliveries (id, rule_id, channel_id, event, kind, project_id, execution_id, dedup_key, status, attempts, error, summary, created_at, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, id, input.ruleId ?? null, input.channelId, input.event, input.kind, input.projectId ?? null, input.executionId ?? null, input.dedupKey ?? null,
    input.status, input.attempts, input.error ?? null, input.summary.slice(0, 500), now.toISOString(), input.sentAt ?? null);

  await run(`DELETE FROM notification_deliveries WHERE id NOT IN (SELECT id FROM notification_deliveries ORDER BY created_at DESC LIMIT ${KEEP_DELIVERIES})`);
  return (await views(await all<DeliveryRow>("SELECT * FROM notification_deliveries WHERE id = ?", id)))[0] as DeliveryRecord;
}

/** Whether the same alert was already sent after `sinceIso`. */
export async function wasSentSince(dedupKey: string, sinceIso: string): Promise<boolean> {
  return Boolean(await one("SELECT 1 FROM notification_deliveries WHERE dedup_key = ? AND status = 'SENT' AND created_at >= ? LIMIT 1", dedupKey, sinceIso));
}

export async function listDeliveries(options: { status?: DeliveryStatus | undefined; limit?: number | undefined } = {}): Promise<DeliveryRecord[]> {
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  const rows = (options.status
    ? await all(`SELECT * FROM notification_deliveries WHERE status = ? ORDER BY created_at DESC, position DESC LIMIT ${limit}`, options.status)
    : await all(`SELECT * FROM notification_deliveries ORDER BY created_at DESC, position DESC LIMIT ${limit}`)) as unknown as DeliveryRow[];
  return views(rows);
}

/** Deliveries with the current names of their rule and channel. */
async function views(rows: DeliveryRow[]): Promise<DeliveryRecord[]> {
  const channels = new Map((await listChannels()).map((channel) => [channel.id, channel]));
  const rules = new Map((await listRules()).map((item) => [item.id, item]));

  return rows.map((row) => ({
    id: row.id,
    ruleId: row.rule_id ?? undefined,
    ruleName: row.rule_id ? rules.get(row.rule_id)?.name : undefined,
    channelId: row.channel_id,
    channelName: channels.get(row.channel_id)?.name,
    channelType: channels.get(row.channel_id)?.type,
    event: row.event as DeliveryRecord["event"],
    kind: row.kind,
    projectId: row.project_id ?? undefined,
    executionId: row.execution_id ?? undefined,
    status: row.status,
    attempts: row.attempts,
    error: row.error ?? undefined,
    summary: row.summary,
    createdAt: row.created_at,
    sentAt: row.sent_at ?? undefined,
  }));
}
