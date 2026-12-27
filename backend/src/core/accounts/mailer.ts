import type {
  AccountConfig,
} from "./account-config.js";

import {
  AccountError,
} from "./account-store.js";

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface StoredMail extends OutgoingMail {
  createdAt: string;
}

export type DeliveryMode = "resend" | "dev";

const MAILBOX_LIMIT = 200;
const devMailbox: StoredMail[] = [];

/** Emails kept in memory when no provider is configured (development only). */
export function devMailboxMessages(): StoredMail[] {
  return [...devMailbox].reverse();
}

export function deliveryModeOf(config: AccountConfig): DeliveryMode | "unavailable" {
  if (config.mail.apiKey && config.mail.from) return "resend";
  return config.production ? "unavailable" : "dev";
}

/**
 * Sends one email with Resend when RESEND_API_KEY and EMAIL_FROM are set;
 * otherwise, outside production, keeps it in the dev mailbox. In production
 * without a provider it fails instead of pretending the email was sent.
 */
export async function sendMail(
  mail: OutgoingMail,
  config: AccountConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<DeliveryMode> {
  const mode = deliveryModeOf(config);

  if (mode === "unavailable") {
    throw new AccountError(503, "mail_unavailable", "Email delivery is not configured: set the Resend API key and sender in Settings → Email.");
  }

  if (mode === "dev") {
    devMailbox.push({ ...mail, createdAt: new Date().toISOString() });
    if (devMailbox.length > MAILBOX_LIMIT) devMailbox.splice(0, devMailbox.length - MAILBOX_LIMIT);
    return "dev";
  }

  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.mail.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.mail.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
  });

  if (!response.ok) {
    const detail = ((await response.json().catch(() => ({}))) as { message?: string }).message;
    throw new AccountError(502, "mail_failed", `The email could not be sent${detail ? `: ${detail}` : ` (Resend ${response.status})`}.`);
  }

  return "resend";
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char] as string);
}

function layout(title: string, paragraphs: string[], action: { label: string; url: string }, footer: string): { html: string; text: string } {
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#1d1d1f;max-width:520px">
<div style="font-weight:700;font-size:15px;letter-spacing:-0.01em;color:#0a84ff;margin-bottom:18px">Qualnexa</div>
<h2 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h2>
${paragraphs.map((paragraph) => `<p style="margin:0 0 14px">${escapeHtml(paragraph)}</p>`).join("\n")}
<p style="margin:22px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#0a84ff;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">${escapeHtml(action.label)}</a></p>
<p style="margin:0;color:#6e6e73;font-size:12px">${escapeHtml(footer)}</p>
</div>`;
  const text = `${title}\n\n${paragraphs.join("\n\n")}\n\n${action.label}: ${action.url}\n\n${footer}`;
  return { html, text };
}

export function verificationMail(to: string, name: string, url: string): OutgoingMail {
  return {
    to,
    subject: "Activate your Qualnexa account",
    ...layout(`Welcome, ${name}`, ["Confirm your email to finish creating your Qualnexa account."], { label: "Activate account", url }, "The link is valid for 7 days. If you did not create this account, ignore this email."),
  };
}

export function invitationMail(to: string, inviter: string, role: string | undefined, url: string): OutgoingMail {
  return {
    to,
    subject: `${inviter} invited you to Qualnexa`,
    ...layout("You're invited to Qualnexa", [role
      ? `${inviter} invited you to share their space as ${role.toLowerCase()}.`
      : `${inviter} invited you to have your own space, with your projects and nobody else's.`, "Qualnexa centralises the test executions, results and quality insights of your projects."], { label: "Accept invitation", url }, "The invitation is valid for 7 days."),
  };
}

export function passwordResetMail(to: string, url: string): OutgoingMail {
  return {
    to,
    subject: "Reset your Qualnexa password",
    ...layout("Reset your password", ["Someone asked to reset the password of your Qualnexa account. Choose a new one with the button below."], { label: "Choose a new password", url }, "The link is valid for 1 hour and can be used once. If it wasn't you, ignore this email: your password stays the same."),
  };
}

export function testMail(to: string, url: string): OutgoingMail {
  return {
    to,
    subject: "Qualnexa test email",
    ...layout("Email delivery works", ["This is a test email sent from Qualnexa Settings."], { label: "Open Qualnexa", url }, "You received it because you pressed “Send test email”."),
  };
}
