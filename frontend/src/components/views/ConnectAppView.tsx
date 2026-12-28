import { useEffect, useState } from "react";
import { ArrowLeftRight, Check, Loader2, Plug, ShieldCheck, X } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";
import { StatusChip } from "../settings/settings-ui";
import { Logo } from "../shell/Logo";
import { Alert, RowsSkeleton, Switch } from "../ui";

interface AppRequest {
  name: string; returnsTo: string; scopes: string[];
  /** The address that proves who it is. */
  host?: string;
  /** What it already may read, if it is connected. */
  has?: string[];
}

const SOURCE = "mcp:source:read";
const READS: [scope: string, text: string][] = [
  ["mcp:projects:read", "See your projects and their tests"],
  ["mcp:runs:read", "See runs, their failures and the history of each test"],
  ["mcp:reports:read", "See quality summaries and AI analyses"],
  ["mcp:artifacts:read", "See what the logs of the runs say"],
];

/** The page that an AI app opens: the person lets it read Qualnexa, or not. */
export function ConnectAppView({ request, email }: { request: string; email: string }) {
  const [app, setApp] = useState<AppRequest | null>(null);
  const [source, setSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    api<AppRequest>("/api/oauth/request", { method: "POST", body: JSON.stringify({ request }) })
      .then((found) => { if (!stopped) { setApp(found); setSource(found.has?.includes(SOURCE) ?? false); } })
      .catch((cause: unknown) => { if (!stopped) setError(cause instanceof Error ? cause.message : "The request could not be loaded."); });
    return () => { stopped = true; };
  }, [request]);

  async function answer(allow: boolean) {
    setBusy(true);
    setError(null);
    try {
      const { redirect } = await api<{ redirect: string }>("/api/oauth/decision", { method: "POST", body: JSON.stringify({ request, allow, source: allow && source }) });
      setAnswered(allow);
      window.location.assign(redirect);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be done.");
      setBusy(false);
    }
  }

  /** It is connected, and the code is what it did not have. */
  const asksForCode = Boolean(app?.has && app.scopes.includes(SOURCE) && !app.has.includes(SOURCE));

  return (
    <div className="qn-page mx-auto max-w-md pt-6">
      <section className="panel rounded-panel p-6">
        {error && <Alert className="mb-4">{error}</Alert>}
        {!app ? (error ? <a href={formatRoute({ view: "AI", tab: "APPS" })} className="qn-btn qn-btn-secondary">See how to connect it</a> : <RowsSkeleton rows={3} />) : answered !== null ? (
          <div className="py-4 text-center" role="status">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]">{answered ? <Check size={22} /> : <X size={22} />}</span>
            <p className="mt-3 text-[15px] font-semibold">{answered ? `${app.name} is connected` : "It was not allowed"}</p>
            <p className="mt-1 text-[13px] text-[var(--text-tertiary)]">{answered ? "Go back to it and ask about your tests." : "You can close this page."}</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-center gap-4" aria-hidden>
              <span className="grid h-12 w-12 place-items-center rounded-[13px] border border-[var(--hairline-strong)]"><Plug size={22} /></span>
              <ArrowLeftRight size={18} className="text-[var(--text-quaternary)]" />
              <Logo size={48} />
            </div>
            <h1 className="mt-5 break-words text-center text-[18px] font-semibold tracking-tight">{app.has ? `${app.name} asks for more` : `Let ${app.name} read Qualnexa?`}</h1>
            <p className="mt-1 text-center text-[13px] text-[var(--text-tertiary)]">With your account, {email}</p>
            {app.host && <p className="mt-1 flex items-center justify-center gap-1.5 text-[12.5px] text-[var(--text-secondary)]"><ShieldCheck size={14} className="text-[var(--accent-strong)]" />From {app.host}</p>}
            <ul className="my-5 space-y-2 text-[13.5px]">
              {READS.filter(([scope]) => app.scopes.includes(scope)).map(([scope, text]) => <li key={scope} className="flex gap-2.5"><Check size={16} className="mt-0.5 shrink-0 text-[var(--accent-strong)]" /><span className="min-w-0 flex-1">{text}</span>{app.has && !app.has.includes(scope) && <StatusChip tone="info">New</StatusChip>}</li>)}
              {!app.scopes.includes(SOURCE) && <li className="flex gap-2.5"><X size={16} className="mt-0.5 shrink-0 text-[var(--text-quaternary)]" />Read the code of the tests</li>}
              <li className="flex gap-2.5"><X size={16} className="mt-0.5 shrink-0 text-[var(--text-quaternary)]" />Run, change or delete anything</li>
            </ul>
            {app.scopes.includes(SOURCE) && (
              <div className={`mb-5 flex items-center gap-3 rounded-control border px-3.5 py-3 ${asksForCode ? "border-[var(--accent-strong)]" : "border-[var(--hairline-strong)]"}`}>
                <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-[13px] font-semibold">Read the code of the tests{asksForCode && <StatusChip tone="info">New</StatusChip>}</span><span className="block text-[12px] leading-5 text-[var(--text-tertiary)]">Also the full text of errors, logs and AI analyses. Turn it on to give it.</span></span>
                <Switch label="Read the code of the tests" checked={source} disabled={busy} onChange={setSource} />
              </div>
            )}
            <p className="mb-5 text-[12.5px] leading-5 text-[var(--text-tertiary)]">The answer goes to <strong className="text-[var(--text-secondary)]">{app.returnsTo}</strong>. Allow it only if you just started this from your AI app. You can disconnect it at any time.</p>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void answer(false)} className="qn-btn qn-btn-secondary flex-1">Don’t allow</button>
              <button type="button" disabled={busy} onClick={() => void answer(true)} className="qn-btn qn-btn-primary flex-1">{busy && <Loader2 size={14} className="animate-spin" />}{asksForCode && !source ? "Continue without it" : "Allow"}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
