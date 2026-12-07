import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  Bot,
  CheckCircle2,
  Cloud,
  ExternalLink,
  HardDrive,
  Loader2,
  Mail,
  Save,
  Send,
  ShieldCheck,
  TriangleAlert,
  Users,
  Zap,
} from "lucide-react";

import type {
  AiStatus,
} from "../../types/ai";

import {
  api,
} from "../../lib/session";

import {
  GitHubMark,
  GoogleMark,
} from "../auth/brand-icons";

import {
  Button,
  CopyField,
  Panel,
  SettingControl,
  StatusChip,
  type Draft,
  type SettingView,
} from "./settings-ui";

interface ConfigSnapshot {
  settings: SettingView[];
  oauth: { google: string; github: string };
  mail: "resend" | "dev" | "unavailable";
  ai: AiStatus;
  publicUrl: string;
  frontendUrl: string;
}

export type ConfigSection = "ai" | "email" | "signin";

type TestResult = { ok: boolean; text: string } | null;

function useConfig() {
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      setSnapshot(await api<ConfigSnapshot>("/api/settings/config"));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the configuration.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change = useCallback((key: string, value: string | boolean | null | undefined) => {
    setSaved(false);
    setDraft((current) => {
      const next = { ...current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  }, []);

  const save = useCallback(async (keys: string[]) => {
    const changes = Object.fromEntries(Object.entries(draft).filter(([key]) => keys.includes(key)));
    if (Object.keys(changes).length === 0) return;
    setSaving(true);
    setError(null);
    try {
      setSnapshot(await api<ConfigSnapshot>("/api/settings/config", { method: "PUT", body: JSON.stringify({ changes }) }));
      setDraft((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save.");
    } finally {
      setSaving(false);
    }
  }, [draft]);

  return { snapshot, error, draft, change, save, saving, saved, reload: load };
}

function SaveBar({ keys, draft, saving, saved, onSave, onDiscard }: { keys: string[]; draft: Draft; saving: boolean; saved: boolean; onSave: () => void; onDiscard: () => void }) {
  const dirty = keys.filter((key) => key in draft).length;
  return (
    <div className="flex items-center gap-2">
      {saved && <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--badge-green-text)]"><CheckCircle2 size={13} />Saved · applied now</span>}
      {dirty > 0 && <Button onClick={onDiscard}>Discard</Button>}
      <Button tone="primary" disabled={dirty === 0 || saving} onClick={onSave}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}Save{dirty > 0 ? ` (${dirty})` : ""}</Button>
    </div>
  );
}

function TestOutcome({ result }: { result: TestResult }) {
  if (!result) return null;
  return (
    <div className={`mt-4 flex items-start gap-2 rounded-[12px] border px-3 py-2.5 text-[12.5px] ${result.ok ? "border-[var(--status-passed)]/25 bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]" : "border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]"}`}>
      {result.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <TriangleAlert size={14} className="mt-0.5 shrink-0" />}
      <span className="break-words">{result.text}</span>
    </div>
  );
}

const PROVIDERS = [
  { id: "anthropic", label: "Claude", detail: "Anthropic API", icon: <Cloud size={15} /> },
  { id: "openai", label: "OpenAI", detail: "Or any compatible API", icon: <Cloud size={15} /> },
  { id: "ollama", label: "Ollama", detail: "Local, data stays here", icon: <HardDrive size={15} /> },
];

/** Settings → AI, Email and Sign-in & access: real configuration (ADMIN). */
export function ConfigSettings({ section, currentEmail }: { section: ConfigSection; currentEmail: string }) {
  const { snapshot, error, draft, change, save, saving, saved, reload } = useConfig();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult>(null);

  const byKey = useMemo(() => new Map((snapshot?.settings ?? []).map((setting) => [setting.key, setting])), [snapshot]);
  const setting = (key: string) => byKey.get(key) as SettingView;
  const valueOf = (key: string): string | undefined => {
    if (key in draft) { const value = draft[key]; return typeof value === "string" ? value : undefined; }
    return byKey.get(key)?.value;
  };
  const control = (key: string, label?: string) => byKey.has(key) ? <SettingControl key={key} setting={setting(key)} draft={draft} onChange={change} labelOverride={label} /> : null;
  const discard = (keys: string[]) => keys.forEach((key) => change(key, undefined));

  async function runTest(url: string, describe: (body: Record<string, unknown>) => string) {
    setTesting(true);
    setResult(null);
    try {
      const response = await fetch(url, { method: "POST", credentials: "include" });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      setResult(response.ok ? { ok: true, text: describe(body) } : { ok: false, text: String(body.message ?? `Failed (${response.status}).`) });
    } catch (cause) {
      setResult({ ok: false, text: cause instanceof Error ? cause.message : "Request failed." });
    } finally {
      setTesting(false);
    }
  }

  if (error && !snapshot) return <div className="rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>;
  if (!snapshot) return <div className="flex items-center gap-2 py-10 text-[13px] text-[var(--text-quaternary)]"><Loader2 size={15} className="animate-spin" />Loading configuration…</div>;

  const errorBanner = error && <div className="mb-4 rounded-[12px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-3 py-2.5 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>;

  if (section === "ai") {
    const keys = ["QUALNEXA_AI_PROVIDER", "QUALNEXA_AI_MODEL", "QUALNEXA_AI_EFFORT", "QUALNEXA_AI_BASE_URL", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"];
    const provider = valueOf("QUALNEXA_AI_PROVIDER") ?? "anthropic";
    const providerLocked = setting("QUALNEXA_AI_PROVIDER")?.locked;
    const dirty = keys.some((key) => key in draft);

    return (
      <div className="space-y-4">
        {errorBanner}
        <Panel
          icon={<Bot size={17} />}
          title="AI provider"
          description="Model used by AI Insights: failure triage, unstable tests, briefings and Ask Qualnexa. Changes apply to the next analysis, without restarting."
          actions={<SaveBar keys={keys} draft={draft} saving={saving} saved={saved} onSave={() => void save(keys).then(() => setResult(null))} onDiscard={() => discard(keys)} />}
        >
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--hairline)] bg-[var(--fill-quinary)] px-3 py-2.5 text-[12px]">
            <span className="font-semibold">Active now:</span>
            <span className="font-mono">{snapshot.ai.provider}{snapshot.ai.model ? ` · ${snapshot.ai.model}` : ""}</span>
            <StatusChip tone={snapshot.ai.ready ? "ok" : "warn"}>{snapshot.ai.ready ? "Ready" : "Not ready"}</StatusChip>
            <span className="text-[var(--text-tertiary)]">{snapshot.ai.detail}</span>
            {dirty && <span className="ml-auto text-[11px] font-semibold text-[var(--accent-strong)]">Save to apply your changes</span>}
          </div>

          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            {PROVIDERS.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={providerLocked}
                onClick={() => change("QUALNEXA_AI_PROVIDER", item.id)}
                className={`flex items-center gap-3 rounded-[14px] border p-3 text-left transition disabled:cursor-not-allowed ${provider === item.id ? "border-[var(--accent-strong)] bg-[var(--accent-soft-surface)] shadow-[0_0_0_3px_var(--accent-soft-surface)]" : "border-[var(--hairline-strong)] hover:bg-[var(--fill-quinary)]"}`}
              >
                <span className={`flex h-8 w-8 items-center justify-center rounded-[10px] ${provider === item.id ? "bg-[var(--accent-strong)] text-white" : "bg-[var(--fill-tertiary)] text-[var(--text-secondary)]"}`}>{item.icon}</span>
                <span>
                  <span className="block text-[13px] font-semibold">{item.label}</span>
                  <span className="block text-[11px] text-[var(--text-tertiary)]">{item.detail}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {control("QUALNEXA_AI_MODEL")}
            {provider === "anthropic" ? control("QUALNEXA_AI_EFFORT") : control("QUALNEXA_AI_BASE_URL")}
            {provider === "anthropic" && <div className="md:col-span-2">{control("ANTHROPIC_API_KEY")}</div>}
            {provider === "openai" && <div className="md:col-span-2">{control("OPENAI_API_KEY")}</div>}
          </div>
        </Panel>

        <Panel
          icon={<Zap size={17} />}
          title="Test connection"
          description="Sends one tiny real request to the active provider and shows which model answered and how long it took."
          actions={<Button tone="primary" disabled={testing || dirty} onClick={() => void runTest("/api/settings/test/ai", (body) => `${String(body.provider)} · ${String(body.model)} answered "${String(body.reply || "OK")}" in ${Number(body.latencyMs).toLocaleString()} ms.`)}>{testing ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}Test connection</Button>}
        >
          <p className="text-[12px] text-[var(--text-tertiary)]">{dirty ? "Save your changes first: the test uses the saved configuration." : snapshot.ai.provider === "ollama" ? "Local models can take a few seconds on the first call while they load." : "Data sent to the provider has secrets redacted."}</p>
          <TestOutcome result={result} />
        </Panel>
      </div>
    );
  }

  if (section === "email") {
    const keys = ["RESEND_API_KEY", "EMAIL_FROM"];
    const dirty = keys.some((key) => key in draft);
    return (
      <div className="space-y-4">
        {errorBanner}
        <Panel
          icon={<Mail size={17} />}
          title="Email delivery"
          description="Activation, invitation and password reset emails are sent with Resend."
          actions={<SaveBar keys={keys} draft={draft} saving={saving} saved={saved} onSave={() => void save(keys)} onDiscard={() => discard(keys)} />}
        >
          <div className="mb-4 flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-semibold">Delivery:</span>
            {snapshot.mail === "resend" ? <StatusChip tone="ok">Resend</StatusChip> : snapshot.mail === "dev" ? <StatusChip tone="info">Local dev mailbox</StatusChip> : <StatusChip tone="warn">Not configured</StatusChip>}
            <span className="text-[var(--text-tertiary)]">{snapshot.mail === "dev" ? "Emails are kept in memory and readable at /api/auth/dev-mailbox (never in production)." : snapshot.mail === "unavailable" ? "Nobody can sign up or be invited until email is configured." : "Emails go to real inboxes."}</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {control("RESEND_API_KEY")}
            {control("EMAIL_FROM")}
          </div>
          <p className="mt-3 text-[11.5px] text-[var(--text-quaternary)]">The sender's domain must be verified in Resend. <a className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-strong)]" href="https://resend.com/domains" target="_blank" rel="noreferrer">Resend domains<ExternalLink size={11} /></a></p>
        </Panel>
        <Panel
          icon={<Send size={17} />}
          title="Send a test email"
          description={`Sends a real email to ${currentEmail} with the saved configuration.`}
          actions={<Button tone="primary" disabled={testing || dirty} onClick={() => void runTest("/api/settings/test/email", (body) => String(body.message ?? "Sent."))}>{testing ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}Send test email</Button>}
        >
          {dirty && <p className="text-[12px] text-[var(--text-tertiary)]">Save your changes first.</p>}
          <TestOutcome result={result} />
        </Panel>
      </div>
    );
  }

  const oauthKeys = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"];
  const accessKeys = ["QUALNEXA_ALLOWED_DOMAINS", "QUALNEXA_OPEN_SIGNUP", "QUALNEXA_SESSION_DAYS"];
  const configured = (id: string, secret: string) => Boolean(valueOf(id) && setting(secret)?.set);

  const providerCard = (title: string, mark: ReactNode, idKey: string, secretKey: string, callback: string, consoleUrl: string, consoleLabel: string) => (
    <div className="rounded-[14px] border border-[var(--hairline)] p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[var(--hairline)] bg-[var(--surface)]">{mark}</span>
        <span className="text-[13.5px] font-semibold">{title}</span>
        <span className="ml-auto">{configured(idKey, secretKey) ? <StatusChip tone="ok">Enabled</StatusChip> : <StatusChip tone="off">Off</StatusChip>}</span>
      </div>
      <div className="space-y-3">
        <CopyField label="Callback URL to register" value={callback} />
        {control(idKey, "Client ID")}
        {control(secretKey, "Client secret")}
        <a href={consoleUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--accent-strong)]">{consoleLabel}<ExternalLink size={11} /></a>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {errorBanner}
      <Panel
        icon={<ShieldCheck size={17} />}
        title="Sign-in methods"
        description="Email and password are always available. Add Google or GitHub so your team signs in with their existing accounts (only verified emails are accepted)."
        actions={<SaveBar keys={oauthKeys} draft={draft} saving={saving} saved={saved} onSave={() => void save(oauthKeys).then(() => void reload())} onDiscard={() => discard(oauthKeys)} />}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {providerCard("Google", <GoogleMark />, "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", snapshot.oauth.google, "https://console.cloud.google.com/apis/credentials", "Google Cloud credentials")}
          {providerCard("GitHub", <GitHubMark />, "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", snapshot.oauth.github, "https://github.com/settings/developers", "GitHub OAuth apps")}
        </div>
        <p className="mt-3 text-[11.5px] text-[var(--text-quaternary)]">Open Qualnexa at <code className="font-mono">{snapshot.frontendUrl}</code> when signing in with a provider: the callback must come back to the same address.</p>
      </Panel>

      <Panel
        icon={<Users size={17} />}
        title="Who can join"
        description="Invited people can always join. Without an invitation, only verified emails of these domains, or anyone if sign-up is open."
        actions={<SaveBar keys={accessKeys} draft={draft} saving={saving} saved={saved} onSave={() => void save(accessKeys)} onDiscard={() => discard(accessKeys)} />}
      >
        <div className="grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2">{control("QUALNEXA_ALLOWED_DOMAINS")}</div>
          {control("QUALNEXA_SESSION_DAYS")}
          <div className="md:col-span-3">{control("QUALNEXA_OPEN_SIGNUP")}</div>
        </div>
      </Panel>
    </div>
  );
}
