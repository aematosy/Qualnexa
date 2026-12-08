import type {
  ExecutionJob,
} from "../execution/model.js";

import {
  redactSecrets,
} from "../ai/redact.js";

import type {
  AffectedTest,
  DetectedEvents,
} from "./event-detector.js";

import type {
  NotificationEvent,
} from "./model.js";

export type Severity = "critical" | "warning" | "good";

/** Channel-independent content of one notification. */
export interface NotificationMessage {
  title: string;
  severity: Severity;
  intro: string;
  facts: Array<[string, string]>;
  tests: AffectedTest[];
  /** Total tests beyond the ones listed. */
  moreTests: number;
  reportUrl?: string | undefined;
  pipelineUrl?: string | undefined;
}

const MAX_TESTS = 5;

const EVENT_TITLE: Record<NotificationEvent, string> = {
  EXECUTION_FAILED: "Execution failed",
  REGRESSION: "Regression detected",
  NEW_FLAKY: "New unstable test",
  PASS_RATE_DROP: "Pass rate dropped",
  RECOVERED: "Back to green",
};

const NONE = "__none__";

function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

/** Secrets redacted, one line, at most `max` characters. */
function clean(text: string, max = 200): string {
  const value = redactSecrets(text).replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function testsOf(event: NotificationEvent, detected: DetectedEvents): AffectedTest[] {
  if (event === "REGRESSION") return detected.regression?.tests ?? [];
  if (event === "NEW_FLAKY") return detected.newFlaky?.tests ?? [];
  if (event === "EXECUTION_FAILED") return detected.failed?.tests ?? [];
  return [];
}

/** The alert for `event` of a finished execution. */
export function buildMessage(event: NotificationEvent, job: ExecutionJob, detected: DetectedEvents, frontendUrl: string, threshold?: number | null): NotificationMessage {
  const tests = testsOf(event, detected);
  const result = job.result;
  const facts: Array<[string, string]> = [["Status", job.status]];
  if (detected.scope.environment !== NONE) facts.push(["Environment", detected.scope.environment]);
  if (detected.scope.branch !== NONE) facts.push(["Branch", detected.scope.branch]);
  if (job.ci?.commit) facts.push(["Commit", job.ci.commit.slice(0, 7)]);
  facts.push(["Origin", job.trigger === "CI" ? `CI${job.ci?.provider ? ` · ${job.ci.provider}` : ""}${job.ci?.buildNumber ? ` #${job.ci.buildNumber}` : ""}` : job.trigger.toLowerCase()]);
  if (result) facts.push(["Tests", `${result.total} · ${result.passed} passed · ${result.failed} failed${result.skipped ? ` · ${result.skipped} skipped` : ""}`]);

  const intro = {
    EXECUTION_FAILED: job.status === "FAILED"
      ? `${result?.failed ?? tests.length} test(s) failed in ${job.projectName}.`
      : `${job.projectName} finished with ${job.status}${job.error ? `: ${clean(job.error, 160)}` : "."}`,
    REGRESSION: `${tests.length} test(s) that passed in the previous run now fail in ${job.projectName}.`,
    NEW_FLAKY: `${tests.length} test(s) in ${job.projectName} started alternating between pass and fail.`,
    PASS_RATE_DROP: `The 7-day pass rate of ${job.projectName} fell from ${percent(detected.passRate.before)} to ${percent(detected.passRate.after)}${threshold !== undefined && threshold !== null ? `, below ${percent(threshold)}` : ""}.`,
    RECOVERED: `${job.projectName} passes again after a ${detected.recovered?.previousStatus.toLowerCase() ?? "failed"} run.`,
  }[event];

  return {
    title: `${EVENT_TITLE[event]} · ${job.projectName}`,
    severity: event === "RECOVERED" ? "good" : event === "NEW_FLAKY" || event === "PASS_RATE_DROP" ? "warning" : "critical",
    intro,
    facts,
    tests: tests.slice(0, MAX_TESTS).map((test) => ({ ...test, name: clean(test.name, 160), message: test.message ? clean(test.message) : undefined })),
    moreTests: Math.max(0, tests.length - MAX_TESTS),
    reportUrl: `${frontendUrl}/#/reports/${encodeURIComponent(job.id)}`,
    pipelineUrl: job.ci?.pipelineUrl && /^https?:\/\//.test(job.ci.pipelineUrl) ? job.ci.pipelineUrl : undefined,
  };
}

const VERDICT_LABEL: Record<string, string> = {
  PRODUCT_BUG: "Product bug", TEST_BUG: "Test bug", ENVIRONMENT: "Environment", TEST_DATA: "Test data",
  FLAKY: "Flaky", INFRASTRUCTURE: "Infrastructure", UNKNOWN: "Unknown",
};

/** Follow-up with the AI triage of an execution. */
export function buildAiMessage(job: ExecutionJob, triage: { summary?: string; findings?: Array<{ test?: string; verdict?: string; confidence?: number; rootCause?: string; suggestedFix?: string }> }, frontendUrl: string): NotificationMessage {
  const findings = triage.findings ?? [];
  return {
    title: `AI analysis · ${job.projectName}`,
    severity: "warning",
    intro: clean(triage.summary ?? "The AI analysis finished.", 600),
    facts: [["Execution", job.id.slice(0, 8)], ["Status", job.status]],
    tests: findings.slice(0, MAX_TESTS).map((finding) => ({
      testKey: finding.test ?? "",
      name: `${VERDICT_LABEL[finding.verdict ?? "UNKNOWN"] ?? finding.verdict} · ${clean(finding.test ?? "", 120)}${finding.confidence !== undefined ? ` (${Math.round(finding.confidence * 100)}%)` : ""}`,
      suite: "",
      message: clean(`${finding.rootCause ?? ""}${finding.suggestedFix ? ` Fix: ${finding.suggestedFix}` : ""}`, 300),
    })),
    moreTests: Math.max(0, findings.length - MAX_TESTS),
    reportUrl: `${frontendUrl}/#/reports/${encodeURIComponent(job.id)}`,
  };
}

export function testMessage(channelName: string, frontendUrl: string): NotificationMessage {
  return {
    title: "Qualnexa test notification",
    severity: "good",
    intro: `This channel ("${channelName}") is connected. Alerts about failures, regressions and pass-rate drops will look like this.`,
    facts: [["Status", "PASSED"], ["Environment", "staging"], ["Branch", "main"]],
    tests: [{ testKey: "example", name: "checkout › pays with card", suite: "checkout.spec.ts", message: "Example: expected 200 but was 500" }],
    moreTests: 0,
    reportUrl: frontendUrl,
  };
}

// ---------------------------------------------------------------- Slack

function slackEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const EMOJI: Record<Severity, string> = { critical: ":red_circle:", warning: ":warning:", good: ":white_check_mark:" };

export function slackPayload(message: NotificationMessage): unknown {
  const blocks: unknown[] = [
    { type: "header", text: { type: "plain_text", text: message.title.slice(0, 150), emoji: true } },
    { type: "section", text: { type: "mrkdwn", text: `${EMOJI[message.severity]} ${slackEscape(message.intro)}` } },
    { type: "section", fields: message.facts.slice(0, 10).map(([key, value]) => ({ type: "mrkdwn", text: `*${slackEscape(key)}*\n${slackEscape(value)}` })) },
  ];

  if (message.tests.length > 0) {
    const lines = message.tests.map((test) => `• *${slackEscape(test.name)}*${test.message ? `\n   \`${slackEscape(test.message)}\`` : ""}`);
    if (message.moreTests > 0) lines.push(`_…and ${message.moreTests} more_`);
    blocks.push({ type: "section", text: { type: "mrkdwn", text: lines.join("\n").slice(0, 2900) } });
  }

  const buttons = [
    ...(message.reportUrl ? [{ type: "button", text: { type: "plain_text", text: "Open in Qualnexa" }, url: message.reportUrl, style: message.severity === "good" ? "primary" : "danger" }] : []),
    ...(message.pipelineUrl ? [{ type: "button", text: { type: "plain_text", text: "Pipeline" }, url: message.pipelineUrl }] : []),
  ];
  if (buttons.length > 0) blocks.push({ type: "actions", elements: buttons });

  return { text: `${message.title}: ${message.intro}`, blocks };
}

// ---------------------------------------------------------------- Teams

const TEAMS_COLOR: Record<Severity, string> = { critical: "Attention", warning: "Warning", good: "Good" };

export function teamsPayload(message: NotificationMessage): unknown {
  const body: unknown[] = [
    { type: "TextBlock", text: message.title, weight: "Bolder", size: "Large", color: TEAMS_COLOR[message.severity], wrap: true },
    { type: "TextBlock", text: message.intro, wrap: true },
    { type: "FactSet", facts: message.facts.map(([title, value]) => ({ title, value })) },
  ];

  for (const test of message.tests) {
    body.push({ type: "TextBlock", text: test.name, weight: "Bolder", wrap: true, spacing: "Medium" });
    if (test.message) body.push({ type: "TextBlock", text: test.message, fontType: "Monospace", isSubtle: true, wrap: true, spacing: "None" });
  }
  if (message.moreTests > 0) body.push({ type: "TextBlock", text: `…and ${message.moreTests} more`, isSubtle: true });

  const actions = [
    ...(message.reportUrl ? [{ type: "Action.OpenUrl", title: "Open in Qualnexa", url: message.reportUrl }] : []),
    ...(message.pipelineUrl ? [{ type: "Action.OpenUrl", title: "Pipeline", url: message.pipelineUrl }] : []),
  ];

  return {
    type: "message",
    attachments: [{
      contentType: "application/vnd.microsoft.card.adaptive",
      content: { $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4", msteams: { width: "Full" }, body, actions },
    }],
  };
}

// ---------------------------------------------------------------- Email

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char] as string);
}

const COLOR: Record<Severity, string> = { critical: "#ff3b30", warning: "#ff9500", good: "#34c759" };

export function emailContent(message: NotificationMessage): { subject: string; html: string; text: string } {
  const facts = message.facts.map(([key, value]) => `<tr><td style="padding:2px 12px 2px 0;color:#6e6e73">${escapeHtml(key)}</td><td style="padding:2px 0">${escapeHtml(value)}</td></tr>`).join("");
  const tests = message.tests.map((test) => `<li style="margin:0 0 8px"><strong>${escapeHtml(test.name)}</strong>${test.message ? `<br><code style="color:#c0392b;font-size:12px">${escapeHtml(test.message)}</code>` : ""}</li>`).join("");
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#1d1d1f;max-width:600px">
<div style="font-weight:700;font-size:14px;color:#0a84ff;margin-bottom:14px">Qualnexa</div>
<h2 style="margin:0 0 8px;font-size:19px;border-left:4px solid ${COLOR[message.severity]};padding-left:10px">${escapeHtml(message.title)}</h2>
<p style="margin:0 0 14px">${escapeHtml(message.intro)}</p>
<table style="font-size:13px;margin:0 0 14px">${facts}</table>
${tests ? `<ul style="padding-left:18px;font-size:13px">${tests}</ul>` : ""}${message.moreTests ? `<p style="color:#6e6e73;font-size:12px">…and ${message.moreTests} more</p>` : ""}
${message.reportUrl ? `<p><a href="${escapeHtml(message.reportUrl)}" style="display:inline-block;background:#0a84ff;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600">Open in Qualnexa</a>${message.pipelineUrl ? ` &nbsp;<a href="${escapeHtml(message.pipelineUrl)}">Pipeline</a>` : ""}</p>` : ""}
</div>`;
  const text = [
    message.title, "", message.intro, "",
    ...message.facts.map(([key, value]) => `${key}: ${value}`), "",
    ...message.tests.map((test) => `- ${test.name}${test.message ? `\n  ${test.message}` : ""}`),
    ...(message.moreTests ? [`…and ${message.moreTests} more`] : []), "",
    ...(message.reportUrl ? [`Open in Qualnexa: ${message.reportUrl}`] : []),
    ...(message.pipelineUrl ? [`Pipeline: ${message.pipelineUrl}`] : []),
  ].join("\n");

  return { subject: `[Qualnexa] ${message.title}`, html, text };
}
