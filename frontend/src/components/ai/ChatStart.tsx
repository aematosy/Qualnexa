import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Plug } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";
import { CopyField } from "../settings/settings-ui";
import { RowsSkeleton } from "../ui";
import { Logo } from "../shell/Logo";
import { ProviderMark } from "./providers";

/** The chat without an AI of its own: first the app that is already connected, and the key as an option. */
export function ChatStart({ about, canManage, onConnect }: { about: { executionId: string; label: string; failed: boolean } | null; canManage: boolean; onConnect: () => void }) {
  const [apps, setApps] = useState<{ name: string }[] | null>(null);

  const load = useCallback(() => {
    api<{ connections: { name: string }[] }>("/api/oauth/connections").then((found) => setApps(found.connections)).catch(() => setApps((now) => now ?? []));
  }, []);
  useEffect(() => {
    load();
    const back = () => { if (!document.hidden) load(); };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => { window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", back); };
  }, [load]);

  if (!apps) return <div className="qc-start"><RowsSkeleton rows={4} /></div>;

  // The Claude app opens from here. Claude Code and the others are opened by the person.
  const claude = apps.find((item) => /claude/i.test(item.name) && !/code/i.test(item.name));
  const app = claude ?? apps[0];
  const question = about
    ? `Use Qualnexa and tell me ${about.failed ? "why this run failed" : "how this run went"}: ${about.executionId}`
    : "Use Qualnexa and tell me what failed in my last run";

  return (
    <div className="qc-start">
      <div className="text-center">
        <Logo size={46} />
        <h2>{about ? `Ask about this run of ${about.label}` : "Ask about your test results"}</h2>
      </div>
      <div className="qn-stagger mt-6 space-y-3">
        <section className="qc-way" data-main="true">
          <div className="flex flex-wrap items-center gap-3">
            {claude ? <ProviderMark provider="anthropic" size={36} /> : <span className="qc-mark h-9 w-9 bg-[var(--accent-fill)]"><Plug size={17} /></span>}
            <div className="min-w-0 flex-1 basis-52">
              <h3 className="flex items-center gap-1.5">{app ? <>{app.name} is connected<Check size={15} className="shrink-0 text-[var(--status-passed)]" /></> : "In the AI app you already use"}</h3>
              <p>{app ? "Ask there, with the plan you already have." : "Claude, Codex, Copilot or Antigravity, with your plan and without a key."}</p>
            </div>
            {claude ? <a href={`https://claude.ai/new?q=${encodeURIComponent(question)}`} target="_blank" rel="noopener noreferrer" className="qn-btn qn-btn-primary">Ask in Claude<ExternalLink size={13} /></a>
              : !app && <a href={formatRoute({ view: "AI", tab: "APPS" })} className="qn-btn qn-btn-primary">Connect my app</a>}
          </div>
          {app && <div className="mt-4"><CopyField label="Question to paste there" value={question} /></div>}
        </section>

        <section className="qc-way">
          <div className="flex flex-wrap items-center gap-3">
            <Logo size={36} />
            <div className="min-w-0 flex-1 basis-52">
              <h3>Chat inside Qualnexa <span className="font-normal text-[var(--text-tertiary)]">(optional)</span></h3>
              <p>{canManage ? "It needs a key. Gemini has a free level with limits, and GitHub Copilot uses your Copilot plan." : "An administrator can turn it on by adding a key."}</p>
            </div>
            {canManage && <button type="button" onClick={onConnect} className="qn-btn qn-btn-secondary">Add a key</button>}
          </div>
        </section>
      </div>
    </div>
  );
}
