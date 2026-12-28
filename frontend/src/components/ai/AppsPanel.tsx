import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, Plug, ShieldCheck } from "lucide-react";

import { connectionsOf, type AppId } from "../../lib/ai-apps";
import { formatRelativeTime } from "../../lib/analytics-format";
import { formatDateTime } from "../../lib/execution-format";
import { api } from "../../lib/session";
import { CopyField } from "../settings/settings-ui";
import { Alert, EmptyState, RowsSkeleton, Section, Segmented, Switch } from "../ui";
import "./ai-chat.css";

interface Connection {
  id: string; name: string; createdAt: string; lastUsedAt?: string; source: boolean; sessions: number;
  /** Only when the app proves who it is. */
  host?: string;
  history: { at: string; action: keyof typeof DECISIONS; scopes: string[] }[];
}
interface Connections { url: string; connections: Connection[] }

const DECISIONS = { CONNECTED: "Connected", CONNECTED_AGAIN: "Connected again", PERMISSIONS_CHANGED: "Permissions changed", DISCONNECTED: "Disconnected" };
const REFRESH_MS = 4_000;
const APP_NAME: Record<AppId, string> = { CLAUDE: "Claude", CODEX: "Codex", COPILOT: "Copilot", ANTIGRAVITY: "Antigravity" };

function guide(app: AppId, url: string): { steps: React.ReactNode[]; command?: { label: string; value: string }; open?: { label: string; href: string } } {
  switch (app) {
    case "CLAUDE": return {
      open: { label: "Open the plugins of Claude", href: "https://claude.ai/customize/connectors" },
      steps: [<>In <strong>Plugins</strong>, press <strong>Add</strong> and choose the custom connector</>, <>Paste the address, continue and press <strong>Add</strong>. Leave the rest as it comes</>, <>Press <strong>Connect</strong>: Qualnexa opens and you press <strong>Allow</strong></>],
      command: { label: "Or in Claude Code", value: `claude mcp add --transport http qualnexa ${url}` },
    };
    case "CODEX": return {
      steps: ["Run this command in a terminal", <>Qualnexa opens and you press <strong>Allow</strong>. If it does not open, run <code className="font-mono">codex mcp login qualnexa</code></>, "The ChatGPT app and the Codex extension of this computer share it"],
      command: { label: "Command", value: `codex mcp add qualnexa --url ${url}` },
    };
    case "COPILOT": return {
      open: { label: "Add it to VS Code", href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "qualnexa", type: "http", url }))}` },
      steps: ["VS Code opens with Qualnexa: press Install", <>Start it: Qualnexa opens and you press <strong>Allow</strong></>, "Ask in the Copilot chat, in agent mode"],
    };
    case "ANTIGRAVITY": return {
      steps: [<>In Antigravity open <strong>Plugins</strong>, <strong>Installed</strong>, <strong>MCP Servers</strong> and add a custom one</>, "Paste the address as the server URL", <>Press <strong>Authenticate</strong>: Qualnexa opens and you press <strong>Allow</strong></>],
    };
  }
}

/** Qualnexa inside the AI apps that each person already uses. */
export function AppsPanel() {
  const [data, setData] = useState<Connections | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [app, setApp] = useState<AppId>("CLAUDE");
  const [now, setNow] = useState(() => Date.now());
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState<AppId | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Connections>("/api/oauth/connections"));
      setNow(Date.now());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The connections could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    // Coming back from the AI app shows the new connection at once.
    const back = () => { if (!document.hidden) void load(); };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [load]);

  async function disconnect(id: string) {
    setBusy(true);
    try {
      await api(`/api/oauth/connections/${encodeURIComponent(id)}`, { method: "DELETE" });
      setAsking(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be disconnected.");
    } finally {
      setBusy(false);
    }
  }

  async function allowCode(id: string, source: boolean) {
    setBusy(true);
    try {
      await api(`/api/oauth/connections/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ source }) });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be changed.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <Alert onRetry={() => void load()}>{error}</Alert> : <div className="panel rounded-panel p-4"><RowsSkeleton rows={4} /></div>;
  const { steps, command, open } = guide(app, data.url);
  const connected = connectionsOf(app, data.connections).length > 0;
  const local = /^http:\/\/(127\.0\.0\.1|localhost)/.test(data.url);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      {error && <Alert className="xl:col-span-2">{error}</Alert>}
      <Section title="Ask Qualnexa from your AI app" description="With the plan you already have, without a key">
        <Segmented<AppId> label="Your app" value={app} onChange={setApp} options={[{ value: "CLAUDE", label: "Claude" }, { value: "CODEX", label: "Codex" }, { value: "COPILOT", label: "Copilot" }, { value: "ANTIGRAVITY", label: "Antigravity" }]} />
        {connected && again !== app ? (
          <div key={`${app}-connected`} className="qc-step py-8 text-center" role="status">
            <span className="qc-done"><Check size={26} /></span>
            <p className="mt-4 text-[15px] font-semibold">{APP_NAME[app]} is connected</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] text-[var(--text-tertiary)]">Open a new chat there and ask, for example:</p>
            <div className="mx-auto mt-4 max-w-md text-left"><CopyField label="Question" value="Use Qualnexa and tell me what failed in my last run" /></div>
            <button type="button" onClick={() => setAgain(app)} className="qn-btn qn-btn-ghost qn-btn-sm mt-4">See the steps again</button>
          </div>
        ) : <div key={app} className="qc-step mt-5">
          {app !== "CODEX" && <CopyField label="Address of Qualnexa" value={data.url} />}
          <ol className="qc-list my-5">
            {steps.map((step, index) => <li key={index}><span>{index + 1}</span><p>{step}</p></li>)}
          </ol>
          {open && <a href={open.href} {...(open.href.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="qn-btn qn-btn-primary mb-5">{open.label}<ExternalLink size={13} /></a>}
          {command && <CopyField label={command.label} value={command.value} />}
          {app === "CLAUDE" && local && <p className="mt-3 text-[12.5px] text-[var(--text-tertiary)]">This Qualnexa is only on this computer: Claude Code reaches it, the Claude app needs the published one.</p>}
        </div>}
      </Section>

      <Section title="Connected apps" description="Only yours" flush={data.connections.length > 0}>
        {data.connections.length === 0 ? <EmptyState icon={<Plug size={20} />} title="No app connected yet">When you allow one, it appears here.</EmptyState> : (
          <ul className="divide-y divide-[var(--hairline)]">
            {data.connections.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium">{item.name}</span><span className="block text-[12px] text-[var(--text-tertiary)]">{item.lastUsedAt ? `Used ${formatRelativeTime(item.lastUsedAt, now)}` : "Not used yet"}{item.host && ` · ${item.host}`}{` · ${item.sessions} active ${item.sessions === 1 ? "session" : "sessions"}`}</span></span>
                {asking === item.id ? (
                  <span className="flex gap-2"><button type="button" onClick={() => setAsking(null)} className="qn-btn qn-btn-ghost qn-btn-sm">Keep</button><button type="button" disabled={busy} onClick={() => void disconnect(item.id)} className="qn-btn qn-btn-danger qn-btn-sm">{busy && <Loader2 size={12} className="animate-spin" />}Disconnect app</button></span>
                ) : <button type="button" onClick={() => setAsking(item.id)} className="qn-btn qn-btn-secondary qn-btn-sm">Disconnect app</button>}
                {asking === item.id && <p role="status" className="w-full text-[12.5px] text-[var(--text-secondary)]">{item.sessions > 1 ? `This ends its ${item.sessions} sessions, on every computer where you use ${item.name}.` : `This ends every session of ${item.name}, on any computer.`} To use it again, you connect it again.</p>}
                <span className="flex w-full items-center gap-3 text-[12.5px] text-[var(--text-secondary)]"><span className="min-w-0 flex-1">Read the code of the tests</span><Switch label={`${item.name} can read the code of the tests`} checked={item.source} disabled={busy} onChange={(source) => void allowCode(item.id, source)} /></span>
                <details className="w-full text-[12px] text-[var(--text-tertiary)]">
                  <summary className="cursor-pointer">What you allowed</summary>
                  <ul className="mt-1.5 space-y-1">
                    {item.history.map((step) => <li key={`${step.at}${step.action}`} className="flex justify-between gap-3"><span>{DECISIONS[step.action]}{step.scopes.length > 0 && (step.scopes.includes("mcp:source:read") ? ", with the code of the tests" : ", without the code of the tests")}</span><time dateTime={step.at} className="shrink-0 tabular-nums">{formatDateTime(step.at)}</time></li>)}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
        <p className={`flex items-start gap-1.5 text-[12px] text-[var(--text-tertiary)] ${data.connections.length > 0 ? "border-t border-[var(--hairline)] px-4 py-3" : ""}`}><ShieldCheck size={14} className="mt-0.5 shrink-0" />They read projects, results and what the logs say. The code of the tests and the full text of errors and logs, only if you turn it on. They cannot run or delete anything, and what they do is in Settings, Activity.</p>
      </Section>
    </div>
  );
}
