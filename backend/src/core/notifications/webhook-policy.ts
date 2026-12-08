import type {
  ChannelType,
} from "./model.js";

import {
  NotificationError,
} from "./model.js";

const ALLOWED: Record<Exclude<ChannelType, "EMAIL">, RegExp[]> = {
  SLACK: [/^hooks\.slack\.com$/],
  TEAMS: [/\.webhook\.office\.com$/, /\.logic\.azure\.com$/, /\.environment\.api\.powerplatform\.com$/],
};

/**
 * A webhook must be HTTPS and, unless any host is allowed, belong to the
 * provider: a webhook URL must not become a way to call internal services.
 */
export function assertWebhookAllowed(type: Exclude<ChannelType, "EMAIL">, raw: string, allowAnyHost: boolean): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new NotificationError(400, "The webhook URL is not a valid URL.");
  }

  if (url.protocol !== "https:") throw new NotificationError(400, "The webhook URL must use https.");
  if (url.username || url.password) throw new NotificationError(400, "The webhook URL must not contain credentials.");

  if (!allowAnyHost && !ALLOWED[type].some((pattern) => pattern.test(url.hostname.toLowerCase()))) {
    throw new NotificationError(400, type === "SLACK"
      ? "Use a Slack incoming webhook (https://hooks.slack.com/…)."
      : "Use a Microsoft Teams webhook (Workflows or connector URL from webhook.office.com / logic.azure.com / powerplatform.com).");
  }

  return url.toString();
}

/** What the UI shows of a webhook: its host and last 4 characters. */
export function webhookHint(url: string): string {
  try {
    return `${new URL(url).hostname}/…${url.slice(-4)}`;
  } catch {
    return "…";
  }
}
