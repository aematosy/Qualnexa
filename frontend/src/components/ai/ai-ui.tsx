import {
  useEffect,
  useState,
} from "react";

import {
  Bot,
  Cloud,
  HardDrive,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";

import type {
  AiStatus,
  Level,
  Verdict,
} from "../../types/ai";

import {
  parseMarkdown,
  type Inline,
} from "../../lib/markdown";

export const VERDICTS: Record<Verdict, { label: string; tone: string; dot: string }> = {
  PRODUCT_BUG: { label: "Product bug", tone: "text-[var(--badge-red-text)] bg-[var(--danger-soft-surface)] border-[var(--danger-soft-border)]", dot: "var(--status-failed)" },
  TEST_BUG: { label: "Test bug", tone: "text-[var(--badge-orange-text)] bg-[var(--warning-soft-surface)] border-[var(--warning-soft-border)]", dot: "var(--status-error)" },
  ENVIRONMENT: { label: "Environment", tone: "text-[#8944ab] dark:text-[#d2a8ff] bg-[#af52de]/10 border-[#af52de]/25", dot: "#af52de" },
  TEST_DATA: { label: "Test data", tone: "text-[var(--badge-blue-text)] bg-[var(--accent-soft-surface)] border-[var(--accent-soft-border)]", dot: "var(--accent-strong)" },
  FLAKY: { label: "Flaky", tone: "text-[#9a6700] dark:text-[#f2cc60] bg-[#fbb315]/12 border-[#fbb315]/30", dot: "#fbb315" },
  INFRASTRUCTURE: { label: "Infrastructure", tone: "text-[var(--text-secondary)] bg-[var(--fill-tertiary)] border-[var(--hairline-strong)]", dot: "var(--text-tertiary)" },
  UNKNOWN: { label: "Unknown", tone: "text-[var(--text-tertiary)] bg-[var(--fill-quaternary)] border-[var(--hairline-strong)]", dot: "var(--text-quinary)" },
};

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const style = VERDICTS[verdict] ?? VERDICTS.UNKNOWN;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${style.tone}`}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: style.dot }} />
      {style.label}
    </span>
  );
}

export function LevelPill({ level, prefix }: { level: Level; prefix: string }) {
  const tone = level === "HIGH"
    ? "text-[var(--badge-red-text)] bg-[var(--danger-soft-surface)]"
    : level === "MEDIUM"
      ? "text-[var(--badge-orange-text)] bg-[var(--warning-soft-surface)]"
      : "text-[var(--badge-green-text)] bg-[var(--success-soft-surface)]";
  return <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${tone}`}>{prefix ? `${prefix} ` : ""}{level.toLowerCase()}</span>;
}

export function ConfidenceMeter({ value }: { value: number }) {
  const percent = Math.round(value * 100);
  const color = value >= 0.75 ? "var(--status-passed)" : value >= 0.45 ? "var(--status-error)" : "var(--status-failed)";
  return (
    <span className="inline-flex items-center gap-2 text-[11px] text-[var(--text-tertiary)]" title="Model confidence">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--fill-tertiary)]">
        <span className="block h-full rounded-full" style={{ width: `${percent}%`, background: color }} />
      </span>
      <span className="font-semibold tabular-nums text-[var(--text-secondary)]">{percent}%</span>
      confidence
    </span>
  );
}

export function useAiStatus() {
  const [status, setStatus] = useState<AiStatus | null>(null);

  useEffect(() => {
    void fetch("/api/ai/status").then(async (response) => setStatus((await response.json()) as AiStatus)).catch(() => setStatus(null));
  }, []);

  return status;
}

const PROVIDER_LABEL: Record<AiStatus["provider"], string> = { anthropic: "Claude", openai: "OpenAI", ollama: "Ollama" };

export function ProviderBadge({ status }: { status: AiStatus }) {
  const Icon = status.external ? Cloud : HardDrive;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-secondary)]" title={status.detail}>
      <Icon size={13} className={status.ready ? "text-[var(--accent-strong)]" : "text-[var(--text-quaternary)]"} />
      {PROVIDER_LABEL[status.provider]}{status.model ? ` · ${status.model}` : ""}
      <span className={`h-1.5 w-1.5 rounded-full ${status.ready ? "bg-[var(--status-passed)]" : "bg-[var(--status-error)]"}`} />
    </span>
  );
}

/** Shown instead of AI actions when the backend has no usable provider. */
export function ProviderSetup({ status }: { status: AiStatus }) {
  return (
    <div className="rounded-[20px] border border-[var(--warning-soft-border)] bg-[var(--warning-soft-surface)] p-5">
      <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--badge-orange-text)]">
        <TriangleAlert size={16} />
        AI provider not ready
      </div>
      <p className="mt-1.5 text-[12.5px] text-[var(--text-secondary)]">{status.detail}</p>
      <div className="mt-3 grid gap-2 text-[11.5px] text-[var(--text-tertiary)] md:grid-cols-3">
        {[
          ["Claude (default)", "ant auth login   # or ANTHROPIC_API_KEY=…"],
          ["Local with Ollama", "QUALNEXA_AI_PROVIDER=ollama\nQUALNEXA_AI_MODEL=qwen3:14b"],
          ["OpenAI", "QUALNEXA_AI_PROVIDER=openai\nQUALNEXA_AI_MODEL=…  OPENAI_API_KEY=…"],
        ].map(([title, code]) => (
          <div key={title} className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface)] p-3">
            <div className="mb-1.5 font-semibold text-[var(--text-secondary)]">{title}</div>
            <pre className="whitespace-pre-wrap font-mono text-[11px]">{code}</pre>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-[var(--text-quaternary)]">Set these for the backend process and restart it. Credentials never reach the browser.</p>
    </div>
  );
}

export function PrivacyNote({ status }: { status: AiStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-quaternary)]">
      <ShieldCheck size={12} />
      {status.external
        ? "Failures, code and logs are sent to the provider with secrets redacted."
        : "Runs locally: data stays on this machine."}
    </span>
  );
}

export function Thinking({ label, since }: { label: string; since?: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const seconds = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : undefined;

  return (
    <div className="flex items-center gap-3 rounded-[16px] border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]/60 px-4 py-3 text-[12.5px] text-[var(--text-secondary)]">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--accent-strong)]">
        <span className="qn-pulse-ring absolute inset-0 rounded-full bg-[var(--accent-strong)]/30" />
        <Bot size={16} className="relative" />
      </span>
      <span className="flex-1">{label}</span>
      {seconds !== undefined && <span className="font-mono text-[11.5px] tabular-nums text-[var(--accent-strong)]">{seconds}s</span>}
    </div>
  );
}

/** Polls `load` while `active`, every `intervalMs`. */
export function usePolling(load: () => void, active: boolean, intervalMs = 1500) {
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(load, intervalMs);
    return () => window.clearInterval(timer);
  }, [load, active, intervalMs]);
}

function InlineText({ content }: { content: Inline[] }) {
  return (
    <>
      {content.map((part, index) => {
        switch (part.type) {
          case "strong": return <strong key={index} className="font-semibold text-[var(--text-primary)]">{part.text}</strong>;
          case "em": return <em key={index}>{part.text}</em>;
          case "code": return <code key={index} className="rounded-[6px] bg-[var(--fill-tertiary)] px-1.5 py-0.5 font-mono text-[11.5px]">{part.text}</code>;
          default: return <span key={index}>{part.text}</span>;
        }
      })}
    </>
  );
}

/** Renders the assistant's Markdown answer as React elements (no raw HTML). */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-2.5 text-[13px] leading-6 text-[var(--text-secondary)]">
      {parseMarkdown(text).map((block, index) => {
        switch (block.type) {
          case "heading":
            return <div key={index} className={`font-semibold tracking-tight text-[var(--text-primary)] ${block.level === 1 ? "text-[16px]" : "text-[14px]"}`}><InlineText content={block.content} /></div>;
          case "paragraph":
            return <p key={index}><InlineText content={block.content} /></p>;
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={index} className={`space-y-1 pl-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
                {block.items.map((item, itemIndex) => <li key={itemIndex}><InlineText content={item} /></li>)}
              </Tag>
            );
          }
          case "code":
            return <pre key={index} className="overflow-x-auto rounded-[12px] bg-[var(--fill-quaternary)] p-3 font-mono text-[11.5px]">{block.text}</pre>;
          case "table":
            return (
              <div key={index} className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-0 text-left text-[12px]">
                  <thead><tr>{block.header.map((cell, cellIndex) => <th key={cellIndex} className="border-b border-[var(--hairline-strong)] px-2 py-1.5 font-semibold text-[var(--text-primary)]"><InlineText content={cell} /></th>)}</tr></thead>
                  <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="border-b border-[var(--hairline)] px-2 py-1.5"><InlineText content={cell} /></td>)}</tr>)}</tbody>
                </table>
              </div>
            );
          case "rule":
            return <hr key={index} className="border-[var(--hairline)]" />;
        }
      })}
    </div>
  );
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => ({}))) as T & { message?: string };

  if (!response.ok) {
    throw new Error(payload.message ?? `Request failed (${response.status}).`);
  }

  return payload;
}

export function formatTokens(usage?: { inputTokens: number; outputTokens: number }): string {
  return usage ? `${(usage.inputTokens + usage.outputTokens).toLocaleString("en-US")} tokens` : "";
}
