import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  Bot,
  Check,
  ChevronDown,
  Cloud,
  ExternalLink,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";

import {
  api,
} from "../../lib/session";

import {
  Panel,
  SettingControl,
  StatusChip,
  type Draft,
  type SettingView,
} from "./settings-ui";

export interface ProviderEntry {
  id: string;
  label: string;
  kind: "anthropic" | "openai-compatible" | "azure-openai";
  description: string;
  defaultBaseUrl?: string;
  keyEnv?: string;
  keyRequired: boolean;
  baseUrlRequired?: boolean;
  structured: "json_schema" | "json_object" | "prompt";
  tools: "yes" | "model-dependent";
  models: "openai-list" | "anthropic-list" | "github-catalog" | "ollama" | "none";
  modelHint: string;
  defaultModel?: string;
  keyUrl?: string;
  docsUrl: string;
  badges: Array<"Local" | "Open models" | "Many models">;
  external: boolean;
}

interface ModelOption { id: string; label?: string; owner?: string }

const STRUCTURED_LABEL: Record<ProviderEntry["structured"], string> = {
  json_schema: "JSON Schema",
  json_object: "JSON mode",
  prompt: "instructions only",
};

function ModelPicker({ setting, value, onChange, provider, saved }: { setting: SettingView; value: string; onChange: (value: string | null | undefined) => void; provider: ProviderEntry; saved: boolean }) {
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setModels(null);
    setError(null);
  }, [provider.id]);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const result = await api<{ models: ModelOption[] }>("/api/settings/ai/models");
      setModels(result.models);
      setOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to list the models.");
    } finally {
      setLoading(false);
    }
  }

  const filtered = (models ?? []).filter((model) => `${model.id} ${model.label ?? ""} ${model.owner ?? ""}`.toLowerCase().includes(query.toLowerCase())).slice(0, 200);

  return (
    <div className="relative">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">{provider.kind === "azure-openai" ? "Deployment (model)" : "Model"}</span>
        {setting.locked && <span className="rounded-full bg-[var(--fill-tertiary)] px-2 py-px text-[10px] font-semibold text-[var(--text-tertiary)]">Set by environment</span>}
      </div>
      <div className="flex gap-2">
        <span className="relative flex-1">
          <input
            disabled={setting.locked}
            value={value}
            onChange={(event) => onChange(event.target.value === "" ? (setting.set ? null : undefined) : event.target.value)}
            onFocus={() => models && setOpen(true)}
            placeholder={provider.defaultModel ? `Default: ${provider.defaultModel}` : provider.modelHint}
            className="h-9 w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 pr-8 font-mono text-[12.5px] outline-none focus:border-[var(--accent-strong)] disabled:bg-[var(--fill-quinary)]"
          />
          {models && <button type="button" onClick={() => setOpen(!open)} aria-label="Show models" className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]"><ChevronDown size={14} /></button>}
        </span>
        {provider.models !== "none" && (
          <button
            type="button"
            disabled={loading || !saved || setting.locked && false}
            onClick={() => void load()}
            title={saved ? "List the models available with the saved configuration" : "Save the provider and its key first"}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[12.5px] font-semibold transition hover:bg-[var(--accent-soft-surface)] disabled:opacity-45"
          >
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}Load models
          </button>
        )}
      </div>
      {!saved && provider.models !== "none" && <p className="mt-1 text-[11px] text-[var(--text-quaternary)]">Save the provider and its key to load its models.</p>}
      {error && <p className="mt-1 text-[11.5px] text-[var(--badge-red-text)]">{error} You can still type the model name.</p>}
      {open && models && (
        <div className="absolute left-0 right-0 z-20 mt-1 overflow-hidden rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] shadow-[0_12px_32px_rgba(0,0,0,0.25)]">
          <div className="flex items-center gap-2 border-b border-[var(--hairline)] px-3 py-2">
            <Search size={13} className="text-[var(--text-quaternary)]" />
            <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${models.length} models…`} className="h-6 flex-1 bg-transparent text-[12.5px] outline-none" />
            <button type="button" onClick={() => setOpen(false)} className="text-[11px] font-semibold text-[var(--text-tertiary)]">Close</button>
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 && <li className="px-3 py-2 text-[12px] text-[var(--text-tertiary)]">No model matches.</li>}
            {filtered.map((model) => (
              <li key={model.id}>
                <button type="button" onClick={() => { onChange(model.id); setOpen(false); setQuery(""); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12.5px] hover:bg-[var(--fill-quinary)]">
                  <span className="w-3">{value === model.id && <Check size={12} className="text-[var(--accent-strong)]" />}</span>
                  <span className="min-w-0 flex-1 truncate font-mono">{model.id}</span>
                  {(model.label && model.label !== model.id) && <span className="truncate text-[11px] text-[var(--text-tertiary)]">{model.label}</span>}
                  {model.owner && <span className="rounded-full bg-[var(--fill-tertiary)] px-1.5 py-px text-[10px] text-[var(--text-secondary)]">{model.owner}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Settings → AI provider: the provider catalog with search, the fields of
 * the chosen provider, its models and what it supports.
 */
export function AiProviderPanel({ settings, draft, onChange, actions, status }: {
  settings: SettingView[];
  draft: Draft;
  onChange: (key: string, value: string | boolean | null | undefined) => void;
  actions: React.ReactNode;
  status: { provider: string; label?: string; model?: string; ready: boolean; detail: string };
}) {
  const [providers, setProviders] = useState<ProviderEntry[]>([]);
  const [copilotNote, setCopilotNote] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    void api<{ providers: ProviderEntry[]; copilotNote: string }>("/api/settings/ai/providers").then((result) => {
      setProviders(result.providers);
      setCopilotNote(result.copilotNote);
    }).catch(() => undefined);
  }, []);

  const byKey = useMemo(() => new Map(settings.map((setting) => [setting.key, setting])), [settings]);
  const valueOf = (key: string): string | undefined => {
    if (key in draft) { const value = draft[key]; return typeof value === "string" ? value : undefined; }
    return byKey.get(key)?.value;
  };

  const providerSetting = byKey.get("QUALNEXA_AI_PROVIDER");
  const selectedId = valueOf("QUALNEXA_AI_PROVIDER") ?? "anthropic";
  const selected = providers.find((provider) => provider.id === selectedId);
  const savedProvider = (providerSetting?.value ?? "anthropic") === selectedId && !("QUALNEXA_AI_PROVIDER" in draft);
  const keySetting = selected?.keyEnv ? byKey.get(selected.keyEnv) : undefined;
  const keyReady = !selected?.keyRequired || Boolean(keySetting?.set && !(selected.keyEnv && selected.keyEnv in draft));
  const search = query.trim().toLowerCase();
  const visible = providers.filter((provider) => !search || `${provider.label} ${provider.description} ${provider.badges.join(" ")}`.toLowerCase().includes(search));
  const looksForCopilot = search.length >= 3 && "copilot".includes(search) || search.includes("copilot");

  const control = (key: string) => {
    const setting = byKey.get(key);
    return setting ? <SettingControl key={key} setting={setting} draft={draft} onChange={onChange} /> : null;
  };

  const providerFields = settings.filter((setting) => setting.provider === selectedId);
  const modelSetting = byKey.get("QUALNEXA_AI_MODEL");

  return (
    <Panel icon={<Bot size={17} />} title="AI provider" description="Model used by AI Insights: failure triage, unstable tests, briefings, Ask Qualnexa and AI notifications. Changes apply to the next analysis, without restarting." actions={actions}>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--hairline)] bg-[var(--fill-quinary)] px-3 py-2.5 text-[12px]">
        <span className="font-semibold">Active now:</span>
        <span className="font-mono">{status.label ?? status.provider}{status.model ? ` · ${status.model}` : ""}</span>
        <StatusChip tone={status.ready ? "ok" : "warn"}>{status.ready ? "Ready" : "Not ready"}</StatusChip>
        <span className="text-[var(--text-tertiary)]">{status.detail}</span>
      </div>

      <div className="mb-3 flex items-center gap-2 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3">
        <Search size={13} className="text-[var(--text-quaternary)]" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search providers: Gemini, local, open models, Copilot…" className="h-9 flex-1 bg-transparent text-[12.5px] outline-none" />
      </div>

      {looksForCopilot && copilotNote && (
        <div className="mb-3 flex items-start gap-2 rounded-[12px] border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <Info size={14} className="mt-0.5 shrink-0 text-[var(--accent-strong)]" />
          <span>{copilotNote} <button type="button" onClick={() => { onChange("QUALNEXA_AI_PROVIDER", "github"); setQuery(""); }} className="font-semibold text-[var(--accent-strong)]">Use GitHub Models</button></span>
        </div>
      )}

      <div className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map((provider) => {
          const active = provider.id === selectedId;
          return (
            <button
              key={provider.id}
              type="button"
              disabled={providerSetting?.locked}
              onClick={() => onChange("QUALNEXA_AI_PROVIDER", provider.id)}
              className={`flex items-start gap-3 rounded-[14px] border p-3 text-left transition disabled:cursor-not-allowed ${active ? "border-[var(--accent-strong)] bg-[var(--accent-soft-surface)] shadow-[0_0_0_3px_var(--accent-soft-surface)]" : "border-[var(--hairline-strong)] hover:bg-[var(--fill-quinary)]"}`}
            >
              <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${active ? "bg-[var(--accent-strong)] text-white" : "bg-[var(--fill-tertiary)] text-[var(--text-secondary)]"}`}>{provider.external ? <Cloud size={15} /> : <HardDrive size={15} />}</span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
                  {provider.label}
                  {provider.badges.map((badge) => <span key={badge} className={`rounded-full px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.06em] ${badge === "Local" ? "bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]" : "bg-[var(--fill-tertiary)] text-[var(--text-secondary)]"}`}>{badge}</span>)}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-[var(--text-tertiary)]">{provider.description}</span>
              </span>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="space-y-4 rounded-[14px] border border-[var(--hairline)] p-4">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-tertiary)]">
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">{selected.label}</span>
            <span>· Structured output: <strong className="text-[var(--text-secondary)]">{STRUCTURED_LABEL[selected.structured]}</strong></span>
            <span>· Tools (Ask Qualnexa): <strong className="text-[var(--text-secondary)]">{selected.tools === "yes" ? "yes" : "depends on the model"}</strong></span>
            <span>· {selected.external ? "Data is sent to the provider (secrets redacted)" : "Runs locally: data stays here"}</span>
            <span className="ml-auto flex gap-3">
              {selected.keyUrl && <a href={selected.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-strong)]">Get a key<ExternalLink size={10} /></a>}
              <a href={selected.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-strong)]">Docs<ExternalLink size={10} /></a>
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {providerFields.map((setting) => <div key={setting.key} className={setting.type === "secret" && providerFields.length === 1 ? "md:col-span-2" : ""}>{control(setting.key)}</div>)}
            {selected.kind !== "anthropic" && selected.kind !== "azure-openai" && (
              <div>{control("QUALNEXA_AI_BASE_URL")}{selected.defaultBaseUrl && <p className="mt-1 font-mono text-[10.5px] text-[var(--text-quaternary)]">Default: {selected.defaultBaseUrl}</p>}</div>
            )}
          </div>

          {modelSetting && (
            <ModelPicker
              setting={modelSetting}
              value={valueOf("QUALNEXA_AI_MODEL") ?? ""}
              onChange={(value) => onChange("QUALNEXA_AI_MODEL", value)}
              provider={selected}
              saved={savedProvider && keyReady}
            />
          )}
        </div>
      )}
    </Panel>
  );
}
