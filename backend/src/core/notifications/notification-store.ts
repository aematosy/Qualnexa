import {
  randomUUID,
} from "node:crypto";

import {
  getDatabase,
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

function db() {
  return getDatabase();
}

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

export function listChannels(): ChannelTarget[] {
  return (db().prepare("SELECT * FROM notification_channels ORDER BY created_at").all() as unknown as ChannelRow[]).map(target);
}

export function getChannel(id: string): ChannelTarget | undefined {
  const row = db().prepare("SELECT * FROM notification_channels WHERE id = ?").get(id) as ChannelRow | undefined;
  return row ? target(row) : undefined;
}

export function saveChannel(input: { id?: string; type: ChannelType; name: string; enabled: boolean; url?: string | undefined; recipients?: string[] | undefined }, by: string, now = new Date()): ChannelTarget {
  const at = now.toISOString();
  const existing = input.id ? db().prepare("SELECT * FROM notification_channels WHERE id = ?").get(input.id) as ChannelRow | undefined : undefined;
  const previous = existing ? JSON.parse(existing.config) as StoredConfig : {};
  const config: StoredConfig = input.type === "EMAIL"
    ? { recipients: input.recipients ?? previous.recipients ?? [] }
    : { url: input.url ? encryptSecret(input.url) : previous.url };

  if (existing) {
    db().prepare("UPDATE notification_channels SET name = ?, config = ?, enabled = ?, updated_at = ? WHERE id = ?")
      .run(input.name, JSON.stringify(config), input.enabled ? 1 : 0, at, existing.id);
    return getChannel(existing.id) as ChannelTarget;
  }

  const id = randomUUID();
  db().prepare("INSERT INTO notification_channels (id, type, name, config, enabled, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, input.type, input.name, JSON.stringify(config), input.enabled ? 1 : 0, at, at, by);
  return getChannel(id) as ChannelTarget;
}

export function deleteChannel(id: string): boolean {
  const removed = Number(db().prepare("DELETE FROM notification_channels WHERE id = ?").run(id).changes) > 0;
  // Rules keep working with their remaining channels.
  for (const rule of listRules()) {
    if (rule.channelIds.includes(id)) saveRule({ ...rule, channelIds: rule.channelIds.filter((channelId) => channelId !== id) }, "system");
  }
  return removed;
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

export function listRules(): NotificationRule[] {
  return (db().prepare("SELECT * FROM notification_rules ORDER BY created_at").all() as unknown as RuleRow[]).map(rule);
}

export function getRule(id: string): NotificationRule | undefined {
  const row = db().prepare("SELECT * FROM notification_rules WHERE id = ?").get(id) as RuleRow | undefined;
  return row ? rule(row) : undefined;
}

export function saveRule(input: Omit<NotificationRule, "id" | "createdAt" | "updatedAt"> & { id?: string | undefined }, by: string, now = new Date()): NotificationRule {
  const at = now.toISOString();
  const values = [input.name, input.enabled ? 1 : 0, JSON.stringify(input.events), JSON.stringify(input.filters), input.passRateThreshold, JSON.stringify(input.channelIds), input.includeAi ? 1 : 0];

  if (input.id && getRule(input.id)) {
    db().prepare("UPDATE notification_rules SET name = ?, enabled = ?, events = ?, filters = ?, pass_rate_threshold = ?, channel_ids = ?, include_ai = ?, updated_at = ? WHERE id = ?")
      .run(...values, at, input.id);
    return getRule(input.id) as NotificationRule;
  }

  const id = randomUUID();
  db().prepare("INSERT INTO notification_rules (id, name, enabled, events, filters, pass_rate_threshold, channel_ids, include_ai, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, ...values, at, at, by);
  return getRule(id) as NotificationRule;
}

export function deleteRule(id: string): boolean {
  return Number(db().prepare("DELETE FROM notification_rules WHERE id = ?").run(id).changes) > 0;
}

export function recordDelivery(input: Omit<DeliveryRecord, "id" | "createdAt" | "ruleName" | "channelName" | "channelType"> & { dedupKey?: string | undefined }, now = new Date()): DeliveryRecord {
  const id = randomUUID();
  db().prepare(`
    INSERT INTO notification_deliveries (id, rule_id, channel_id, event, kind, project_id, execution_id, dedup_key, status, attempts, error, summary, created_at, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, input.ruleId ?? null, input.channelId, input.event, input.kind, input.projectId ?? null, input.executionId ?? null, input.dedupKey ?? null,
    input.status, input.attempts, input.error ?? null, input.summary.slice(0, 500), now.toISOString(), input.sentAt ?? null);

  db().prepare(`DELETE FROM notification_deliveries WHERE id NOT IN (SELECT id FROM notification_deliveries ORDER BY created_at DESC LIMIT ${KEEP_DELIVERIES})`).run();
  return listDeliveries({ limit: 1 })[0] as DeliveryRecord;
}

/** Whether the same alert was already sent after `sinceIso`. */
export function wasSentSince(dedupKey: string, sinceIso: string): boolean {
  return Boolean(db().prepare("SELECT 1 FROM notification_deliveries WHERE dedup_key = ? AND status = 'SENT' AND created_at >= ? LIMIT 1").get(dedupKey, sinceIso));
}

export function listDeliveries(options: { status?: DeliveryStatus | undefined; limit?: number | undefined } = {}): DeliveryRecord[] {
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  const rows = (options.status
    ? db().prepare(`SELECT * FROM notification_deliveries WHERE status = ? ORDER BY created_at DESC, rowid DESC LIMIT ${limit}`).all(options.status)
    : db().prepare(`SELECT * FROM notification_deliveries ORDER BY created_at DESC, rowid DESC LIMIT ${limit}`).all()) as unknown as DeliveryRow[];
  const channels = new Map(listChannels().map((channel) => [channel.id, channel]));
  const rules = new Map(listRules().map((item) => [item.id, item]));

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
