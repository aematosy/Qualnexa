export type ChannelType = "SLACK" | "TEAMS" | "EMAIL";

export type NotificationEvent = "EXECUTION_FAILED" | "REGRESSION" | "NEW_FLAKY" | "PASS_RATE_DROP" | "RECOVERED";

export const NOTIFICATION_EVENTS: NotificationEvent[] = ["EXECUTION_FAILED", "REGRESSION", "NEW_FLAKY", "PASS_RATE_DROP", "RECOVERED"];

export type Origin = "LOCAL" | "CI";

export type DeliveryKind = "ALERT" | "AI_FOLLOW_UP" | "TEST";

export type DeliveryStatus = "SENT" | "FAILED" | "SUPPRESSED" | "SKIPPED";

/** A channel as the UI sees it: never the webhook URL. */
export interface ChannelView {
  id: string;
  type: ChannelType;
  name: string;
  enabled: boolean;
  /** `hooks.slack.com/…a1b2` for webhooks. */
  hint?: string | undefined;
  recipients?: string[] | undefined;
  createdAt: string;
  updatedAt: string;
}

/** A channel with what is needed to send (backend only). */
export interface ChannelTarget extends ChannelView {
  url?: string | undefined;
}

export interface RuleFilters {
  projectIds: string[];
  environments: string[];
  branches: string[];
  origins: Origin[];
}

export interface NotificationRule {
  id: string;
  name: string;
  enabled: boolean;
  events: NotificationEvent[];
  filters: RuleFilters;
  /** 0..1, for PASS_RATE_DROP. */
  passRateThreshold: number | null;
  channelIds: string[];
  includeAi: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRecord {
  id: string;
  ruleId?: string | undefined;
  ruleName?: string | undefined;
  channelId: string;
  channelName?: string | undefined;
  channelType?: ChannelType | undefined;
  event: NotificationEvent | "TEST";
  kind: DeliveryKind;
  projectId?: string | undefined;
  executionId?: string | undefined;
  status: DeliveryStatus;
  attempts: number;
  error?: string | undefined;
  summary: string;
  createdAt: string;
  sentAt?: string | undefined;
}

export class NotificationError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}
