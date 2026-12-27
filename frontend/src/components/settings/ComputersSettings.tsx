import { useCallback, useEffect, useState } from "react";
import { Monitor, X } from "lucide-react";

import type { Computer } from "../../types/computer";
import { formatRoute } from "../../lib/app-route";
import { lastSeen, systemOf } from "../../lib/computers";
import { api } from "../../lib/session";
import { Alert, EmptyState, RowsSkeleton } from "../ui";
import { ConnectComputer } from "./ConnectComputer";
import { FoundProjects } from "./FoundProjects";
import { Button, Panel, StatusChip } from "./settings-ui";

const STATUS = {
  ONLINE: { tone: "ok", label: "Online" }, OFFLINE: { tone: "off", label: "Offline" },
  REVOKED: { tone: "off", label: "Disconnected" }, ERROR: { tone: "warn", label: "Update the Agent" },
} as const;
const ENGINE = { READY: { tone: "ok", label: "Ready" }, STARTING: { tone: "info", label: "Starting" }, ERROR: { tone: "warn", label: "Error" } } as const;
const REFRESH_MS = 5_000;

type Act = (work: () => Promise<void>) => Promise<void>;
const urlOf = (computer: Computer) => `/api/runners/${encodeURIComponent(computer.id)}`;

/** What a computer without the Agent shares, and with whom. */
function Shared({ computer, busy, act }: { computer: Computer; busy: boolean; act: Act }) {
  return (
    <div className="text-[12.5px] text-[var(--text-tertiary)]">
      <p className="mt-0.5">{computer.projects.length === 0 ? "Shares no project yet" : computer.projects.map((project, index) => (
        <span key={project.id}>{index > 0 && ", "}<a href={formatRoute({ view: "PROJECT", projectId: project.id, tab: "OVERVIEW" })} className="font-medium text-[var(--accent-strong)]">{project.name}</a>
          {computer.online && <button type="button" disabled={busy} title={`Stop sharing ${project.name}. Its history stays.`} aria-label={`Stop sharing ${project.name}`} onClick={() => void act(async () => { await api(`${urlOf(computer)}/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" }); })} className="ml-0.5 p-0.5 align-middle text-[var(--text-quaternary)] hover:text-[var(--badge-red-text)]"><X size={12} /></button>}</span>
      ))}</p>
      <label className="mt-1.5 flex items-center gap-2 text-[var(--text-secondary)]">
        <input type="checkbox" checked={computer.membersCanRun} disabled={busy} className="h-4 w-4 accent-[var(--accent-fill)]"
          onChange={(event) => { const membersCanRun = event.target.checked; void act(async () => { await api(urlOf(computer), { method: "PATCH", body: JSON.stringify({ membersCanRun }) }); }); }} />
        Members can run tests on it too
      </label>
      {computer.found.length > 0 && <div className="mt-3"><p className="mb-1.5 font-medium">Found in its folders</p><FoundProjects computer={computer} /></div>}
    </div>
  );
}

/** Settings → Computers (ADMIN): the ones that run the tests of this published Qualnexa. */
export function ComputersSettings() {
  const [computers, setComputers] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setComputers(await api<Computer[]>("/api/runners?revoked=true"));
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

  return (
    <div className="space-y-5">
      {error && <Alert className="" onRetry={() => void load()}>{error}</Alert>}

      <Panel title="Computers" description="The ones connected to this Qualnexa. Disconnecting one does not delete anything on it.">
        {!computers ? <RowsSkeleton rows={2} /> : computers.length === 0 ? (
          <EmptyState icon={<Monitor size={24} />} title="No computer yet">Open Qualnexa Agent on the one that has your tests and press Connect to Qualnexa.</EmptyState>
        ) : (
          <div className="-mx-5 overflow-x-auto">
            <table className="qn-table">
              <thead><tr><th>Computer</th><th>OS</th><th>Agent</th><th>Engine</th><th>Status</th><th>Last seen</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {computers.map((computer) => (
                  <tr key={computer.id}>
                    <td className="min-w-44">
                      <span className="break-words font-medium">{computer.name}</span>
                      {computer.status === "REVOKED" && <p className="mt-0.5 text-[12.5px] text-[var(--text-tertiary)]">To connect it again, press <strong className="font-medium">Connect to Qualnexa</strong> in the Qualnexa Agent window of that computer.</p>}
                      {!computer.agentVersion && <Shared computer={computer} busy={busy} act={act} />}
                    </td>
                    <td className="whitespace-nowrap">{systemOf(computer)}</td>
                    <td className="whitespace-nowrap">{computer.agentVersion ?? "–"}</td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">{computer.engineVersion ?? "–"}{computer.engine && <StatusChip tone={ENGINE[computer.engine].tone}>{ENGINE[computer.engine].label}</StatusChip>}</span>
                    </td>
                    {removing === computer.id ? (
                      <td colSpan={3} className="whitespace-nowrap text-right">
                        <span className="inline-flex items-center gap-2">
                          <Button onClick={() => setRemoving(null)}>Keep</Button>
                          <Button tone="danger" disabled={busy} onClick={() => void act(async () => { await api(urlOf(computer), { method: "DELETE" }); setRemoving(null); })}>Disconnect it</Button>
                        </span>
                      </td>
                    ) : (
                      <>
                        <td className="whitespace-nowrap"><StatusChip tone={STATUS[computer.status].tone}>{STATUS[computer.status].label}</StatusChip></td>
                        <td className="whitespace-nowrap text-[var(--text-tertiary)]" title={computer.lastSeenAt && new Date(computer.lastSeenAt).toLocaleString()}>{lastSeen(computer)}</td>
                        <td className="whitespace-nowrap text-right">{computer.status !== "REVOKED" && <Button aria-label={`Disconnect ${computer.name}`} onClick={() => setRemoving(computer.id)}>Disconnect</Button>}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <details className="panel rounded-panel p-5">
        <summary className="cursor-pointer text-[13px] font-medium text-[var(--text-secondary)]">Run tests on a computer without Qualnexa Agent</summary>
        <div className="mt-3 space-y-3">
          <p className="max-w-xl text-[12.5px] leading-5 text-[var(--text-tertiary)]">The Agent does not run tests from here yet. This other way does, and it is not for connecting the Agent: it needs the latest Qualnexa downloaded and open on that computer. Then choose its folders in Projects → Add project.</p>
          <ConnectComputer key={computers?.length ?? 0} label="Connect without the Agent" />
        </div>
      </details>
    </div>
  );
}
