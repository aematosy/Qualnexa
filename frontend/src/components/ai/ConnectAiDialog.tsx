import { useEffect, useState } from "react";
import { ArrowLeft, Check, ChevronRight, ExternalLink, Loader2, ShieldCheck } from "lucide-react";

import { chatModels, suggestedModel, type ModelOption } from "../../lib/ai-models";
import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";
import type { ProviderEntry } from "../settings/AiProviderPanel";
import type { SettingView } from "../settings/settings-ui";
import { Alert, Dialog } from "../ui";
import { GUIDED, ProviderMark, type AiChoice } from "./providers";

type Step = "CHOOSE" | "KEY" | "MODEL" | "DONE";

const reason = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback);

/** Leaves an AI ready for the chat: which one, its key, its model and a real question to check it. */
export function ConnectAiDialog({ connected, onClose, onConnected }: { connected: AiChoice[]; onClose: () => void; onConnected: (provider: string) => void }) {
  const [step, setStep] = useState<Step>("CHOOSE");
  const [provider, setProvider] = useState(GUIDED[0]!);
  const [entries, setEntries] = useState<ProviderEntry[]>([]);
  const [settings, setSettings] = useState<SettingView[]>([]);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<{ providers: ProviderEntry[] }>("/api/settings/ai/providers").then((result) => setEntries(result.providers)).catch(() => undefined);
    void api<{ settings: SettingView[] }>("/api/settings/config").then((result) => setSettings(result.settings)).catch(() => undefined);
  }, []);

  const entry = entries.find((item) => item.id === provider.id);
  const saved = settings.find((setting) => setting.key === entry?.keyEnv && setting.set);

  function choose(next: (typeof GUIDED)[number]) {
    setProvider(next);
    setKey("");
    setError(null);
    setStep("KEY");
  }

  async function saveKey() {
    if (!entry?.keyEnv) return;
    setBusy(true);
    setError(null);
    try {
      if (key.trim()) {
        const result = await api<{ settings: SettingView[] }>("/api/settings/config", { method: "PUT", body: JSON.stringify({ changes: { [entry.keyEnv]: key.trim() } }) });
        if (result.settings) setSettings(result.settings);
        setKey("");
      }
      const found = await api<{ models: ModelOption[] }>(`/api/settings/ai/models?provider=${encodeURIComponent(provider.id)}`);
      const usable = chatModels(found.models);
      setModels(usable);
      setModel(suggestedModel(provider.id, usable, connected.find((choice) => choice.provider === provider.id)?.model, entry.defaultModel));
      setStep("MODEL");
    } catch (cause) {
      setError(reason(cause, "The key could not be checked."));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings/ai/models", { method: "PUT", body: JSON.stringify({ provider: provider.id, model }) });
      await api("/api/settings/test/ai", { method: "POST", body: JSON.stringify({ provider: provider.id }) });
      setStep("DONE");
      onConnected(provider.id);
    } catch (cause) {
      setError(reason(cause, "The model did not answer."));
    } finally {
      setBusy(false);
    }
  }

  const position = { CHOOSE: 0, KEY: 1, MODEL: 2, DONE: 3 }[step];

  return (
    <Dialog title={step === "CHOOSE" ? "Add a key for the chat" : `Connect ${provider.name}`} onClose={onClose} width="max-w-lg"
      footer={step === "KEY" ? (
        <>
          <button type="button" onClick={() => { setStep("CHOOSE"); setError(null); }} className="qn-btn qn-btn-ghost mr-auto"><ArrowLeft size={14} />Back</button>
          <button type="submit" form="qc-key" disabled={busy || !entry || (!key.trim() && !saved)} className="qn-btn qn-btn-primary">{busy && <Loader2 size={14} className="animate-spin" />}Continue</button>
        </>
      ) : step === "MODEL" ? (
        <>
          <button type="button" onClick={() => { setStep("KEY"); setError(null); }} className="qn-btn qn-btn-ghost mr-auto"><ArrowLeft size={14} />Back</button>
          <button type="button" disabled={busy || !model} onClick={() => void finish()} className="qn-btn qn-btn-primary">{busy && <Loader2 size={14} className="animate-spin" />}{busy ? "Asking it a question" : "Connect"}</button>
        </>
      ) : step === "DONE" ? <button type="button" onClick={onClose} className="qn-btn qn-btn-primary">Start chatting</button> : undefined}>
      <div className="qc-progress" aria-hidden>{[0, 1, 2].map((index) => <span key={index} data-on={index < position || (index === position && step !== "DONE") || step === "DONE"} />)}</div>
      {error && <Alert className="mb-4">{error}</Alert>}

      <div key={step} className="qc-step">
        {step === "CHOOSE" && (
          <>
            <ul className="space-y-2">
              {GUIDED.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => choose(item)} className="qc-option">
                    <ProviderMark provider={item.id} size={34} />
                    <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold">{item.name}</span><span className="block text-[12.5px] text-[var(--text-tertiary)]">{item.plan}</span></span>
                    {connected.some((choice) => choice.provider === item.id) ? <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--badge-green-text)]"><Check size={13} />Connected</span> : <ChevronRight size={16} className="text-[var(--text-quaternary)]" />}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[12.5px] text-[var(--text-tertiary)]">Azure, Groq, Mistral and others are in <a href={formatRoute({ view: "SETTINGS", tab: "AI" })} className="font-medium text-[var(--accent-strong)]">Settings</a>. Antigravity, Codex and the Claude app connect from <a href={formatRoute({ view: "AI", tab: "APPS" })} onClick={onClose} className="font-medium text-[var(--accent-strong)]">Your AI apps</a>, with the plan you already have.</p>
          </>
        )}

        {step === "KEY" && (
          <form id="qc-key" onSubmit={(event) => { event.preventDefault(); if (!busy && (key.trim() || saved)) void saveKey(); }}>
            <p className="mb-4 text-[13px] text-[var(--text-secondary)]">{provider.plan}{provider.id === "anthropic" && <> To use your plan, connect <a href={formatRoute({ view: "AI", tab: "APPS" })} onClick={onClose} className="font-medium text-[var(--accent-strong)]">Your AI apps</a>.</>}</p>
            <ol className="qc-list">
              {provider.steps.map((text, index) => (
                <li key={text}><span>{index + 1}</span><div><p>{text}</p>
                  {index === 0 && entry?.keyUrl && <a href={entry.keyUrl} target="_blank" rel="noopener noreferrer" className="qn-btn qn-btn-secondary qn-btn-sm mt-2">Open the page<ExternalLink size={12} /></a>}
                </div></li>
              ))}
              <li><span>3</span><div className="min-w-0 flex-1"><label htmlFor="qc-key-value">Paste it here</label>
                <input id="qc-key-value" type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder={saved ? `One is saved (${saved.hint ?? "…"}). Leave it empty to use it` : provider.id === "copilot" ? "github_pat_…" : "Key"} className="qn-input mt-2 w-full font-mono" />
              </div></li>
            </ol>
            <p className="mt-4 flex items-start gap-1.5 text-[12px] text-[var(--text-tertiary)]"><ShieldCheck size={14} className="mt-0.5 shrink-0" />It is stored encrypted and never shown again. The whole team uses this AI from the chat.</p>
          </form>
        )}

        {step === "MODEL" && (
          <>
            <label className="block text-[13px] font-medium" htmlFor="qc-model">Model</label>
            <select id="qc-model" value={model} onChange={(event) => setModel(event.target.value)} className="qn-input mt-2 w-full">
              {models.map((item) => <option key={item.id} value={item.id}>{item.label && item.label !== item.id ? `${item.label} (${item.id})` : item.id}</option>)}
            </select>
            <p className="mt-3 text-[12.5px] text-[var(--text-tertiary)]">Qualnexa asks it one short question to check that it answers.</p>
          </>
        )}

        {step === "DONE" && (
          <div className="py-6 text-center">
            <span className="qc-done"><Check size={26} /></span>
            <p className="mt-4 text-[15px] font-semibold">{provider.name} is ready</p>
            <p className="mt-1 text-[13px] text-[var(--text-tertiary)]">Choose it in the chat, next to the question.</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
