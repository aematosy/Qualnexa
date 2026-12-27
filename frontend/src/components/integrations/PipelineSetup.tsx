import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronRight, ExternalLink, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";

import type { ProjectManifest } from "../../types/api-project";
import type { ExecutionSummary } from "../../types/execution-job";
import { formatRelativeTime } from "../../lib/analytics-format";
import { cleanEnvironment, pipelineStep, PROVIDERS, secretPlace, TOOLS, toolOf, type Provider, type Tool } from "../../lib/pipeline-steps";
import { api } from "../../lib/session";
import { GitHubMark } from "../auth/brand-icons";
import { Alert, CopyButton, Dialog } from "../ui";

interface KeyInfo { id: string; name: string; hint: string; createdAt: string; lastUsedAt?: string; revokedAt?: string }

function Step({ number, title, done, children }: { number: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <li data-done={done}>
      <span className="qi-number" aria-hidden>{done ? <Check size={15} strokeWidth={3} /> : number}</span>
      <div className="min-w-0">
        <h3 className="flex min-h-[30px] items-center text-[14px] font-semibold">{title}{done && <span className="sr-only"> (done)</span>}</h3>
        <div className="mt-1.5 text-[13px] leading-5 text-[var(--text-secondary)]">{children}</div>
      </div>
    </li>
  );
}

function CopyRow({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <span className="w-12 shrink-0 text-[12px] text-[var(--text-tertiary)]">{label}</span>
      <code className={`min-w-0 flex-1 break-all font-mono text-[12px] ${secret ? "text-[var(--badge-green-text)]" : ""}`}>{value}</code>
      <CopyButton value={value} label={`Copy the ${label.toLowerCase()}`} />
    </div>
  );
}

/** Connects the pipeline of a project: where it runs, its key, what to paste, and the wait for the first result. */
export function PipelineSetup({ project, canManage, last, receiving, onChanged, onOpenReport }: { project: ProjectManifest; canManage: boolean; last: ExecutionSummary | undefined; receiving: boolean; onChanged: () => void; onOpenReport: (executionId: string) => void }) {
  const [provider, setProvider] = useState<Provider>(() => PROVIDERS.find((item) => item.id === last?.ci?.provider)?.id ?? "github");
  const [tool, setTool] = useState<Tool>(() => toolOf(project));
  const [environment, setEnvironment] = useState(last?.environment ?? "qa");
  const [keys, setKeys] = useState<KeyInfo[] | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<KeyInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stopped = false;
    api<KeyInfo[]>(`/api/projects/${encodeURIComponent(project.id)}/ingest-tokens`).then((items) => {
      if (stopped) return;
      setKeys(items.filter((item) => !item.revokedAt));
      setNow(Date.now());
    }).catch((cause: unknown) => { if (!stopped) setError(cause instanceof Error ? cause.message : "The keys could not be loaded."); });
    return () => { stopped = true; };
    // A result says when its key was used.
  }, [project.id, last?.id]);

  async function act(action: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const createKey = () => act(async () => {
    const name = PROVIDERS.find((item) => item.id === provider)?.name ?? provider;
    const { token, info } = await api<{ token: string; info: KeyInfo }>(`/api/projects/${encodeURIComponent(project.id)}/ingest-tokens`, { method: "POST", body: JSON.stringify({ name: provider === "other" ? "Pipeline" : name }) });
    setNow(Date.now());
    setNewKey(token);
    setKeys((current) => [info, ...current ?? []]);
  }, "The key could not be created.");

  const revoke = (key: KeyInfo) => act(async () => {
    setRevoking(null);
    await api(`/api/ingest-tokens/${encodeURIComponent(key.id)}`, { method: "DELETE" });
    setKeys((current) => (current ?? []).filter((item) => item.id !== key.id));
    if (newKey?.startsWith(key.hint.replace(/[…*.]+$/, ""))) setNewKey(null);
  }, "The key could not be revoked.");

  const place = secretPlace(provider, project.github?.repository);
  const step = pipelineStep(provider, tool, window.location.origin, environment);
  const hasKey = Boolean(keys?.length);

  return (
    <>
      {error && <Alert>{error}</Alert>}
      <ol className="qi-steps">
        <Step number={1} title="Where do your tests run?" done={hasKey}>
          <div role="radiogroup" aria-label="Pipeline" className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-4">
            {PROVIDERS.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={item.id === provider} onClick={() => setProvider(item.id)}
                className={`relative rounded-control border px-3 py-2.5 text-left transition ${item.id === provider ? "border-[var(--accent-fill)] bg-[var(--accent-soft-surface)]" : "border-[var(--hairline-strong)] hover:border-[var(--hairline-heavy)] hover:bg-[var(--fill-quinary)]"}`}>
                <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">{item.id === "github" && <GitHubMark size={14} />}{item.name}</span>
                <span className="block text-[12px] text-[var(--text-tertiary)]">{item.detail}</span>
              </button>
            ))}
          </div>
        </Step>

        <Step number={2} title="Save its key in the pipeline" done={hasKey && !newKey}>
          <p>The key lets the pipeline send results to this project, and nothing else.</p>
          {newKey ? (
            <div className="qn-enter mt-3 space-y-3">
              <p className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
                {place.path.map((part, index) => <span key={part} className="inline-flex items-center gap-1">{index > 0 && <ChevronRight size={13} className="text-[var(--text-quinary)]" />}<b className="font-semibold text-[var(--text-primary)]">{part}</b></span>)}
                {place.link && <a href={place.link} target="_blank" rel="noreferrer noopener" className="ml-2 inline-flex items-center gap-1 font-semibold text-[var(--accent-strong)] hover:underline">Open it in GitHub<ExternalLink size={12} /></a>}
              </p>
              <div className="divide-y divide-[var(--success-soft-border)] rounded-control border border-[var(--success-soft-border)] bg-[var(--success-soft-surface)]">
                <CopyRow label="Name" value="QUALNEXA_TOKEN" />
                <CopyRow label="Value" value={newKey} secret />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => setNewKey(null)} className="qn-btn qn-btn-secondary"><Check size={14} />I saved it</button>
                <span className="text-[12px] text-[var(--text-tertiary)]">Copy it now: Qualnexa will not show it again.</span>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {keys?.map((key) => (
                <div key={key.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-control border border-[var(--hairline)] bg-[var(--fill-quinary)] px-3 py-2">
                  <KeyRound size={14} className="text-[var(--accent-strong)]" />
                  <span className="font-semibold text-[var(--text-primary)]">{key.name}</span>
                  <code className="font-mono text-[12px]">{key.hint}</code>
                  <span className="text-[12px] text-[var(--text-tertiary)]">{key.lastUsedAt ? `Used ${formatRelativeTime(key.lastUsedAt, now)}` : "Not used yet"}</span>
                  {canManage && <button type="button" onClick={() => setRevoking(key)} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--badge-red-text)] hover:underline"><Trash2 size={12} />Revoke</button>}
                </div>
              ))}
              {canManage ? (
                <button type="button" disabled={busy || !keys} onClick={() => void createKey()} className={`qn-btn ${hasKey ? "qn-btn-secondary" : "qn-btn-primary"}`}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : hasKey ? <Plus size={14} /> : <KeyRound size={14} />}{hasKey ? "Create another key" : "Create the key"}
                </button>
              ) : !hasKey && <p className="text-[var(--text-tertiary)]">Ask an administrator to create it.</p>}
            </div>
          )}
        </Step>

        <Step number={3} title="Paste this in your pipeline" done={receiving}>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
            <label className="block min-w-0"><span className="mb-1 block text-[12px] text-[var(--text-tertiary)]">Your tests use</span>
              <select value={tool} onChange={(event) => setTool(event.target.value as Tool)} className="qn-input w-full">
                {(Object.keys(TOOLS) as Tool[]).map((id) => <option key={id} value={id}>{TOOLS[id].name}</option>)}
              </select>
            </label>
            <label className="block"><span className="mb-1 block text-[12px] text-[var(--text-tertiary)]">Environment</span>
              <input value={environment} onChange={(event) => setEnvironment(cleanEnvironment(event.target.value))} placeholder="Optional" className="qn-input w-full" />
            </label>
          </div>
          <figure className="mt-3 overflow-hidden rounded-control border border-[var(--hairline-strong)]">
            <figcaption className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--fill-quaternary)] py-1.5 pl-4 pr-2 font-mono text-[12px]">{step.file}<CopyButton value={step.code} label="Copy the step" /></figcaption>
            <pre className="overflow-x-auto bg-[var(--fill-quinary)] p-4 font-mono text-[12px] leading-5 text-[var(--text-primary)]">{step.code}</pre>
          </figure>
          <p className="mt-2 text-[12px] text-[var(--text-tertiary)]">If you already have the line that runs the tests, keep yours and add only the rest. A failed test never stops the sending, and the HTML report goes with the results when there is one.</p>
          <details className="mt-2 text-[12px] text-[var(--text-tertiary)]">
            <summary className="cursor-pointer font-semibold text-[var(--text-secondary)]">More options</summary>
            <ul className="mt-1.5 space-y-1">
              <li><code className="font-mono">QUALNEXA_ARTIFACT</code>: the folder of the HTML report, if it is not found by itself.</li>
              <li><code className="font-mono">QUALNEXA_ANALYZE=true</code>: the AI looks at the failed runs.</li>
              <li><code className="font-mono">QUALNEXA_STRICT=true</code>: the pipeline fails when there are no results to send.</li>
            </ul>
          </details>
        </Step>

        <Step number={4} title={receiving ? "It works" : "Run the pipeline"} done={receiving}>
          {receiving && last ? (
            <button type="button" onClick={() => onOpenReport(last.id)} className="inline-flex items-center gap-1 font-semibold text-[var(--accent-strong)] hover:underline">Open the last result<ArrowRight size={13} /></button>
          ) : hasKey ? (
            <p role="status" className="inline-flex items-center gap-2.5"><span className="relative h-2 w-2"><span className="qn-pulse-ring absolute inset-0 rounded-full bg-[var(--accent-fill)]" /><span className="absolute inset-0 rounded-full bg-[var(--accent-fill)]" /></span>Waiting for the first result. This page changes by itself when it arrives.</p>
          ) : <p className="text-[var(--text-tertiary)]">Its results will appear here.</p>}
        </Step>
      </ol>

      {revoking && (
        <Dialog title={`Revoke the key “${revoking.name}”?`} onClose={() => setRevoking(null)} width="max-w-md"
          footer={<><button type="button" onClick={() => setRevoking(null)} className="qn-btn qn-btn-secondary">Keep it</button><button type="button" onClick={() => void revoke(revoking)} className="qn-btn qn-btn-danger">Revoke</button></>}>
          <p className="text-[13px] leading-5 text-[var(--text-secondary)]">The pipelines that use <code className="font-mono">{revoking.hint}</code> stop sending results. The ones already received stay.</p>
        </Dialog>
      )}
    </>
  );
}
