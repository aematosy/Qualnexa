import { useCallback, useEffect, useState } from "react";
import { CircleCheck, CircleX, Laptop } from "lucide-react";

import type { Computer, ComputerTools } from "../types/computer";
import { systemOf } from "../lib/computers";
import { formatRoute } from "../lib/app-route";
import { formatDateTime } from "../lib/execution-format";
import { api } from "../lib/session";
import { LANGUAGES } from "../lib/tool-versions";
import { Alert, Dialog, RefreshButton, RowsSkeleton, Section } from "./ui";

/** What a computer has installed, asked to it. `load(true)` makes it look again. */
export function useComputerTools(id: string | undefined) {
  const [tools, setTools] = useState<ComputerTools | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(id));

  const load = useCallback(async (again = false) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      setTools(await api<ComputerTools>(`/api/runners/${encodeURIComponent(id)}/tools${again ? "?again=true" : ""}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The computer did not answer.");
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  return { tools, error, loading, load };
}

export function ComputerToolsDialog({ computer, onClose }: { computer: Computer; onClose: () => void }) {
  const { tools, error, loading, load } = useComputerTools(computer.id);
  return (
    <Dialog title={`Installed on ${computer.name}`} description={tools ? `Checked ${formatDateTime(tools.checkedAt)}` : systemOf(computer)} onClose={onClose} width="max-w-xl" flush
      footer={<RefreshButton onClick={() => void load(true)} loading={loading} />}>
      {error && <div className="p-5"><Alert className="" onRetry={() => void load()}>{error}</Alert></div>}
      {!tools ? !error && <RowsSkeleton rows={6} /> : (
        <div className="animate-fade-in">
          <dl className="divide-y divide-[var(--hairline)] border-b border-[var(--hairline)]">
            {Object.entries(LANGUAGES).map(([type, name]) => {
              const versions = tools.runtimes.filter((item) => item.type === type);
              return (
                <div key={type} className="flex gap-4 px-5 py-3 text-[13px]">
                  <dt className="w-20 shrink-0 pt-0.5 font-semibold">{name}</dt>
                  <dd className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    {versions.length === 0 && <span className="pt-0.5 text-[var(--text-tertiary)]">Not installed</span>}
                    {versions.map(({ version, origin, isDefault }, index) => (
                      <span key={`${version}-${index}`} className={`rounded-chip border px-2 py-0.5 text-[12px] ${isDefault ? "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]" : "border-[var(--hairline-strong)]"}`}>
                        <span className="font-mono">{version}</span>{isDefault ? " default" : origin === "QUALNEXA" ? " kept by Qualnexa" : ""}
                      </span>
                    ))}
                  </dd>
                </div>
              );
            })}
          </dl>
          <ul className="grid gap-x-6 px-5 py-3 sm:grid-cols-2">
            {tools.tools.map((tool) => (
              <li key={tool.id} className="flex items-center gap-2.5 py-1.5 text-[13px]">
                {tool.found ? <CircleCheck size={15} className="shrink-0 text-[var(--status-passed)]" /> : <CircleX size={15} className="shrink-0 text-[var(--text-quinary)]" />}
                <span className="flex-1">{tool.name}</span>
                <span className={tool.found ? "font-mono text-[12px] text-[var(--text-secondary)]" : "text-[12px] text-[var(--text-quaternary)]"}>{tool.found ? tool.version ?? "Installed" : tool.prepared ? "Added when needed" : "Not installed"}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-[var(--hairline)] px-5 py-3 text-[12.5px] leading-5 text-[var(--text-tertiary)]">When a project needs something that is missing, Qualnexa keeps it once in a folder of its own. What you have installed does not change.</p>
        </div>
      )}
    </Dialog>
  );
}

/** The connected computers, in the dashboard, with what each one has installed. */
export function DashboardComputers() {
  const [computers, setComputers] = useState<Computer[]>([]);
  const [open, setOpen] = useState<Computer | null>(null);
  useEffect(() => {
    const load = () => { if (document.visibilityState === "visible") void api<Computer[]>("/api/runners").then(setComputers, () => undefined); };
    load();
    const timer = window.setInterval(load, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  if (computers.length === 0) return null;
  return (
    <Section title="Computers" flush className="mb-5" actions={<a href={formatRoute({ view: "SETTINGS", tab: "COMPUTERS" })} className="text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline">Manage</a>}>
      <ul className="divide-y divide-[var(--hairline)]">
        {computers.map((computer) => (
          <li key={computer.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-[13px]">
            <span className="relative shrink-0 text-[var(--text-tertiary)]"><Laptop size={17} />{computer.online && <span aria-hidden className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-[var(--status-passed)]" />}</span>
            <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{computer.name}</span><span className="text-[var(--text-tertiary)]"> {systemOf(computer)} · {computer.online ? "Online" : "Offline"}</span></span>
            <button type="button" onClick={() => setOpen(computer)} className="qn-btn qn-btn-secondary qn-btn-sm">See installed tools</button>
          </li>
        ))}
      </ul>
      {open && <ComputerToolsDialog computer={open} onClose={() => setOpen(null)} />}
    </Section>
  );
}
