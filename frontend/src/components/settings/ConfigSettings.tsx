import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  CheckCircle2,
  ExternalLink,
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
  formatDateTime,
} from "../../lib/execution-format";

import {
  AiProviderPanel,
} from "./AiProviderPanel";

import {
  ANALYST_KEYS,
  AnalystPanel,
} from "./AnalystPanel";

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

/** GitHub's own form, already filled in with the least that is needed. */
const GITHUB_KEY_PAGE = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: "Qualnexa", description: "Runs the tests from Qualnexa", contents: "read", actions: "write", expires_in: "90" })}`;

interface ConfigSnapshot {
  settings: SettingView[];
  ai: AiStatus;
  /** From here on, only for the owner of the installation. */
  oauth: { google: string; github: string };
  mail: "resend" | "dev" | "unavailable";
  storage: { kind: "folder" | "s3"; location: string; problem?: { at: string; reason: string } };
  publicUrl: string;
  frontendUrl: string;
}

export type ConfigSection = "ai" | "email" | "signin" | "storage" | "github" | "limits";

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
    <div className={`mt-4 flex items-start gap-2 rounded-control border px-3 py-2.5 text-[12.5px] ${result.ok ? "border-[var(--status-passed)]/25 bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]" : "border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]"}`}>
      {result.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <TriangleAlert size={14} className="mt-0.5 shrink-0" />}
      <span className="break-words">{result.text}</span>
    </div>
  );
}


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

  async function runTest(url: string, describe: (body: Record<string, unknown>) => string, method = "POST") {
    setTesting(true);
    setResult(null);
    try {
      const response = await fetch(url, { method, credentials: "include" });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      setResult(response.ok ? { ok: true, text: describe(body) } : { ok: false, text: String(body.message ?? `Failed (${response.status}).`) });
    } catch (cause) {
      setResult({ ok: false, text: cause instanceof Error ? cause.message : "Request failed." });
    } finally {
      setTesting(false);
    }
  }

  if (error && !snapshot) return <div className="rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>;
  if (!snapshot) return <div className="flex items-center gap-2 py-10 text-[13px] text-[var(--text-quaternary)]"><Loader2 size={15} className="animate-spin" />Loading configuration…</div>;

  const errorBanner = error && <div className="mb-4 rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-3 py-2.5 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>;

  if (section === "ai") {
    const keys = snapshot.settings.filter((item) => item.section === "ai" && !ANALYST_KEYS.includes(item.key)).map((item) => item.key);
    const dirty = keys.some((key) => key in draft);

    return (
      <div className="space-y-4">
        {errorBanner}
        <AiProviderPanel
          settings={snapshot.settings.filter((item) => item.section === "ai")}
          draft={draft}
          onChange={change}
          status={snapshot.ai}
          actions={<SaveBar keys={keys} draft={draft} saving={saving} saved={saved} onSave={() => void save(keys).then(() => setResult(null))} onDiscard={() => discard(keys)} />}
        />

        <Panel
          icon={<Zap size={17} />}
          title="Test connection"
          description="Sends one tiny real request to the active provider and shows which model answered and how long it took."
          actions={<Button tone="primary" disabled={testing || dirty} onClick={() => void runTest("/api/settings/test/ai", (body) => `${String(body.provider)} · ${String(body.model)} answered "${String(body.reply || "OK")}" in ${Number(body.latencyMs).toLocaleString()} ms.`)}>{testing ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}Test connection</Button>}
        >
          <p className="text-[12px] text-[var(--text-tertiary)]">{dirty ? "Save your changes first: the test uses the saved configuration." : snapshot.ai.external ? "Data sent to the provider has secrets redacted." : "Local models can take a few seconds on the first call while they load."}</p>
          <TestOutcome result={result} />
        </Panel>

        <AnalystPanel
          settings={snapshot.settings}
          draft={draft}
          onChange={change}
          actions={<SaveBar keys={ANALYST_KEYS} draft={draft} saving={saving} saved={saved} onSave={() => void save(ANALYST_KEYS)} onDiscard={() => discard(ANALYST_KEYS)} />}
        />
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

  if (section === "github") {
    const keys = ["QUALNEXA_GITHUB_TOKEN"];
    const dirty = keys.some((key) => key in draft);
    const describe = (body: unknown) => {
      const names = (body as { name: string }[]).map((item) => item.name);
      return names.length === 0 ? "GitHub accepts the key, but it includes no repository." : `GitHub accepts the key. It sees ${names.length === 1 ? "1 repository" : `${names.length} repositories`}: ${names.slice(0, 5).join(", ")}${names.length > 5 ? "…" : ""}`;
    };
    return (
      <div className="space-y-4">
        {errorBanner}
        <Panel title="Run tests in GitHub" description="With a key of GitHub, Qualnexa starts your workflows and their results come back here. Your computer can be off."
          actions={<SaveBar keys={keys} draft={draft} saving={saving} saved={saved} onSave={() => void save(keys).then(() => setResult(null))} onDiscard={() => discard(keys)} />}>
          <ol className="mb-4 list-decimal space-y-1.5 pl-5 text-[13px] leading-5 text-[var(--text-secondary)]">
            <li><a className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-strong)]" href={GITHUB_KEY_PAGE} target="_blank" rel="noreferrer">Create the key in GitHub<ExternalLink size={11} /></a>. Its permissions are already chosen: start workflows and read the code.</li>
            <li>In <b className="font-medium">Repository access</b>, choose <b className="font-medium">Only select repositories</b> and mark those of your tests.</li>
            <li>Copy the key and paste it here. It is stored encrypted and never shown again.</li>
          </ol>
          {control("QUALNEXA_GITHUB_TOKEN")}
          <p className="mt-3 text-[12px] text-[var(--text-quaternary)]">Then, in Projects → Add project, choose GitHub Actions. A project that already receives results has the button Connect GitHub.</p>
        </Panel>
        <Panel title="Test the key" description="Asks GitHub which repositories it sees. It starts nothing."
          actions={<Button tone="primary" disabled={testing || dirty || !setting("QUALNEXA_GITHUB_TOKEN")?.set} onClick={() => void runTest("/api/github/repositories", describe, "GET")}>{testing ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}Test the key</Button>}>
          {dirty && <p className="text-[12px] text-[var(--text-tertiary)]">Save the key first.</p>}
          <TestOutcome result={result} />
        </Panel>
      </div>
    );
  }

  if (section === "limits") {
    const keys = snapshot.settings.filter((item) => item.section === "limits").map((item) => item.key);
    return (
      <div className="space-y-4">
        {errorBanner}
        <Panel
          title="Limits of the other spaces"
          description="How much each person with their own projects can use of this Qualnexa. Your space has no limits."
          actions={<SaveBar keys={keys} draft={draft} saving={saving} saved={saved} onSave={() => void save(keys)} onDiscard={() => discard(keys)} />}
        >
          <div className="grid gap-4 md:grid-cols-2">{keys.map((key) => control(key))}</div>
          <p className="mt-4 text-[12px] leading-5 text-[var(--text-tertiary)]">With a lower limit nothing is removed: what a space already has stays, and it cannot add more. Only files and logs older than the days that you choose are deleted.</p>
        </Panel>
      </div>
    );
  }

  if (section === "storage") {
    const keys = ["QUALNEXA_FILES_RETENTION_DAYS", "QUALNEXA_LOGS_RETENTION_DAYS"];
    const { storage } = snapshot;
    return (
      <div className="space-y-4">
        {errorBanner}
        <Panel title="Where files are kept" description="Reports, evidence and the logs of finished runs. Downloads always go through Qualnexa and need a signed-in user.">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <StatusChip tone={storage.problem ? "warn" : "ok"}>{storage.kind === "s3" ? "Cloud storage" : "This server"}</StatusChip>
            <span className="min-w-0 break-all font-medium">{storage.location}</span>
          </div>
          {storage.problem && <p className="mt-3 text-[12.5px] text-[var(--badge-orange-text)]">Some files or logs could not be stored ({storage.problem.reason}, {formatDateTime(storage.problem.at)}). Nothing is lost: they are kept on the server and Qualnexa tries again every 10 minutes.</p>}
          {storage.kind === "folder" && <p className="mt-3 text-[12px] text-[var(--text-tertiary)]">To keep them in Cloudflare R2 or another S3-compatible service, set the <code className="font-mono">QUALNEXA_S3_*</code> variables of the backend and restart it.</p>}
        </Panel>
        <Panel
          title="How long to keep them"
          description="Empty keeps them forever. Deleting starts within 10 minutes of saving; runs, results and metrics are never deleted."
          actions={<SaveBar keys={keys} draft={draft} saving={saving} saved={saved} onSave={() => void save(keys)} onDiscard={() => discard(keys)} />}
        >
          <div className="grid gap-4 md:grid-cols-2">{keys.map((key) => control(key))}</div>
        </Panel>
      </div>
    );
  }

  const oauthKeys = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"];
  const accessKeys = ["QUALNEXA_ALLOWED_DOMAINS", "QUALNEXA_OPEN_SIGNUP", "QUALNEXA_SESSION_DAYS"];
  const configured = (id: string, secret: string) => Boolean(valueOf(id) && setting(secret)?.set);

  const providerCard = (title: string, mark: ReactNode, idKey: string, secretKey: string, callback: string, consoleUrl: string, consoleLabel: string, steps: string[]) => (
    <div className="rounded-control border border-[var(--hairline)] p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-control border border-[var(--hairline)] bg-[var(--surface)]">{mark}</span>
        <span className="text-[13.5px] font-semibold">{title}</span>
        <span className="ml-auto">{configured(idKey, secretKey) ? <StatusChip tone="ok">Enabled</StatusChip> : <StatusChip tone="off">Off</StatusChip>}</span>
      </div>
      <div className="space-y-3">
        {!configured(idKey, secretKey) && <ol className="list-decimal space-y-1 pl-4 text-[12px] leading-5 text-[var(--text-secondary)]">{steps.map((step) => <li key={step}>{step}</li>)}</ol>}
        <CopyField label="Application address" value={snapshot.frontendUrl} />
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
        description="Add Google or GitHub so people create their account and sign in with one they already have. No email is sent. Who has a password keeps using it."
        actions={<SaveBar keys={oauthKeys} draft={draft} saving={saving} saved={saved} onSave={() => void save(oauthKeys).then(() => void reload())} onDiscard={() => discard(oauthKeys)} />}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {providerCard("Google", <GoogleMark />, "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", snapshot.oauth.google, "https://console.cloud.google.com/apis/credentials", "Google Cloud credentials", ["Open Google Cloud credentials and create or choose a project.", "In the consent screen choose External, and publish the app: in testing, only the people you list can enter.", "Create an OAuth client ID of type Web application, with the callback below as authorized redirect URI.", "Paste its ID and secret here, and save."])}
          {providerCard("GitHub", <GitHubMark />, "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", snapshot.oauth.github, "https://github.com/settings/developers", "GitHub OAuth apps", ["Open GitHub OAuth apps and choose New OAuth app.", "Use the two addresses below as homepage and callback.", "Register it, and generate a client secret.", "Paste its ID and secret here, and save."])}
        </div>
        <p className="mt-3 text-[11.5px] text-[var(--text-quaternary)]">Open Qualnexa at <code className="font-mono">{snapshot.frontendUrl}</code> when signing in with a provider: the callback must come back to the same address.</p>
      </Panel>

      <Panel
        icon={<Users size={17} />}
        title="Who can join"
        description="Invited people can always create an account. Without an invitation, only verified emails of these domains, or anyone if sign-up is open. Each one gets a space of their own: they never see your projects."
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
