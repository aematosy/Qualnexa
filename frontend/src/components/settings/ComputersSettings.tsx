import { useCallback, useEffect, useState } from "react";
import { Monitor, X } from "lucide-react";

import type { Computer } from "../../types/computer";
import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";
import { Alert, EmptyState, RowsSkeleton } from "../ui";
import { ConnectComputer } from "./ConnectComputer";
import { FoundProjects } from "./FoundProjects";
import { Button, Panel, StatusChip } from "./settings-ui";

const SYSTEMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };
const REFRESH_MS = 5_000;

/** Settings → Computers (ADMIN): the ones that run the tests of this published Qualnexa. */
export function ComputersSettings() {
  const [computers, setComputers] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setComputers(await api<Computer[]>("/api/runners"));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The computers could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be done.");
    } finally {
      setBusy(false);
    }
  }

  const url = (computer: Computer) => `/api/runners/${encodeURIComponent(computer.id)}`;

  return (
    <div className="space-y-5">
      {error && <Alert className="" onRetry={() => void load()}>{error}</Alert>}

      <Panel title="Computers" description="They run your tests with the code they have. Tools that are missing are prepared on their own, without installing them. Each one only runs the projects shared on it.">
        {!computers ? <RowsSkeleton rows={2} /> : computers.length === 0 ? (
          <EmptyState icon={<Monitor size={24} />} title="No computer yet">Connect the one where your tests already run, and run them from here.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--hairline)]">
            {computers.map((computer) => (
              <li key={computer.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 py-3.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2"><span className="break-all text-[13.5px] font-semibold">{computer.name}</span><StatusChip tone={computer.online ? "ok" : "off"}>{computer.online ? "Connected" : "Off or asleep"}</StatusChip></div>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-tertiary)]">{SYSTEMS[computer.platform] ?? computer.platform} · {computer.projects.length === 0 ? "shares no project yet" : computer.projects.map((project, index) => (
                    <span key={project.id}>{index > 0 && ", "}<a href={formatRoute({ view: "PROJECT", projectId: project.id, tab: "OVERVIEW" })} className="font-medium text-[var(--accent-strong)]">{project.name}</a>
                      {computer.online && <button type="button" disabled={busy} title={`Stop sharing ${project.name}. Its history stays.`} aria-label={`Stop sharing ${project.name}`} onClick={() => void act(async () => { await api(`${url(computer)}/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" }); })} className="ml-0.5 p-0.5 align-middle text-[var(--text-quaternary)] hover:text-[var(--badge-red-text)]"><X size={12} /></button>}</span>
                  ))}</p>
                  <label className="mt-2 flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                    <input type="checkbox" checked={computer.membersCanRun} disabled={busy} className="h-4 w-4 accent-[var(--accent-fill)]"
                      onChange={(event) => { const membersCanRun = event.target.checked; void act(async () => { await api(url(computer), { method: "PATCH", body: JSON.stringify({ membersCanRun }) }); }); }} />
                    Members of the team can run tests on it, not only administrators
                  </label>
                  {computer.found.length > 0 && <div className="mt-3"><p className="mb-1.5 text-[12.5px] font-medium">Found in its folders</p><FoundProjects computer={computer} /></div>}
                </div>
                {removing === computer.id ? (
                  <div className="flex items-center gap-2">
                    <Button onClick={() => setRemoving(null)}>Keep</Button>
                    <Button tone="danger" disabled={busy} onClick={() => void act(async () => { await api(url(computer), { method: "DELETE" }); setRemoving(null); })}>Disconnect it</Button>
                  </div>
                ) : <Button onClick={() => setRemoving(computer.id)}>Disconnect</Button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Connect a computer" description="It works on macOS, Windows and Linux. Then choose its folders in Projects → Add project.">
        <ConnectComputer key={computers?.length ?? 0} label="Connect a computer" />
      </Panel>
    </div>
  );
}
