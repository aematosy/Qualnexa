import { useCallback, useEffect, useState } from "react";
import { FolderCode, FolderPlus, Laptop, ShieldCheck, X } from "lucide-react";

import type { Computer } from "../../types/computer";
import { formatRoute } from "../../lib/app-route";
import { lastSeen, systemOf } from "../../lib/computers";
import { api } from "../../lib/session";
import { ComputerToolsDialog } from "../ComputerTools";
import { Alert, RowsSkeleton } from "../ui";
import { ConnectAgent } from "./ConnectAgent";
import { FoundProjects } from "./FoundProjects";
import { Button, Panel, StatusChip } from "./settings-ui";

const STATUS = {
  ONLINE: { tone: "ok", label: "Online" }, OFFLINE: { tone: "off", label: "Offline" },
  REVOKED: { tone: "off", label: "Disconnected" }, ERROR: { tone: "warn", label: "Update the Agent" },
} as const;
const ENGINE = { READY: { tone: "ok", label: "Ready" }, STARTING: { tone: "info", label: "Getting ready" }, ERROR: { tone: "warn", label: "Engine stopped: press Retry in its Agent" } } as const;
const REFRESH_MS = 5_000;

type Act = (work: () => Promise<void>) => Promise<void>;
const urlOf = (computer: Computer) => `/api/runners/${encodeURIComponent(computer.id)}`;

/** A computer, what can be run on it, and what can be done with it. */
function ComputerRow({ computer, busy, act, onChooseFolder }: { computer: Computer; busy: boolean; act: Act; onChooseFolder: () => void }) {
  const [removing, setRemoving] = useState(false);
  const [seeingTools, setSeeingTools] = useState(false);
  const revoked = computer.status === "REVOKED";
  const { tone, label } = computer.engine && computer.engine !== "READY" ? ENGINE[computer.engine] : STATUS[computer.status];
  return (
    <li className="px-5 py-5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <span className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-control ${computer.online ? "bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]" : "bg-[var(--fill-tertiary)] text-[var(--text-tertiary)]"}`}>
          <Laptop size={20} />
          {computer.online && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5"><span className="qn-ping" /><span className="absolute inset-0 rounded-full border-2 border-[var(--surface)] bg-[var(--status-passed)]" /></span>}
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold"><span className="break-all">{computer.name}</span><StatusChip tone={tone}>{label}</StatusChip></p>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-tertiary)]" title={computer.lastSeenAt && new Date(computer.lastSeenAt).toLocaleString()}>
            {[systemOf(computer), computer.agentVersion && `Agent ${computer.agentVersion}`, computer.engineVersion && `Engine ${computer.engineVersion}`, !computer.online && computer.lastSeenAt && `Last seen ${lastSeen(computer).toLowerCase()}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {removing ? (
            <>
              <span className="text-[12.5px] text-[var(--text-secondary)]">Disconnect it? Its files stay.</span>
              <Button onClick={() => setRemoving(false)}>Keep</Button>
              <Button tone="danger" disabled={busy} onClick={() => void act(async () => { await api(urlOf(computer), { method: "DELETE" }); setRemoving(false); })}>Disconnect</Button>
            </>
          ) : revoked ? <ConnectAgent label="Connect again" /> : (
            <>
              {computer.online && <Button tone="primary" onClick={onChooseFolder}><FolderPlus size={14} />Add a project</Button>}
              <Button onClick={() => setSeeingTools(true)}>Installed tools</Button>
              <Button aria-label={`Disconnect ${computer.name}`} onClick={() => setRemoving(true)}>Disconnect</Button>
            </>
          )}
        </div>
      </div>

      {seeingTools && <ComputerToolsDialog computer={computer} onClose={() => setSeeingTools(false)} />}

      {!revoked && (
        <div className="mt-4 text-[13px] sm:pl-[60px]">
          {computer.projects.length > 0 ? (
            <ul className="qn-stagger flex flex-wrap gap-2">
              {computer.projects.map((project) => (
                <li key={project.id} className="flex items-center rounded-control border border-[var(--hairline-strong)] bg-[var(--surface)]">
                  <a href={formatRoute({ view: "PROJECT", projectId: project.id, tab: "OVERVIEW" })} className="flex items-center gap-2 px-3 py-1.5 font-medium transition-colors hover:text-[var(--accent-strong)]"><FolderCode size={14} className="text-[var(--text-tertiary)]" />{project.name}</a>
                  {computer.online && <button type="button" disabled={busy} title={`Remove ${project.name} from here. Its files and its history stay.`} aria-label={`Remove ${project.name}`} onClick={() => void act(async () => { await api(`${urlOf(computer)}/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" }); })} className="p-2 text-[var(--text-quaternary)] transition-colors hover:text-[var(--badge-red-text)]"><X size={13} /></button>}
                </li>
              ))}
            </ul>
          ) : <p className="text-[var(--text-tertiary)]">{computer.online ? "No project yet. Press Add a project and choose its folder." : "No project yet."}</p>}
          {computer.found.length > 0 && <div className="mt-4"><p className="mb-1.5 font-medium">Also found in its folders</p><FoundProjects computer={computer} /></div>}
          <label className="mt-4 flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={computer.membersCanRun} disabled={busy} className="h-4 w-4 accent-[var(--accent-fill)]"
              onChange={(event) => { const membersCanRun = event.target.checked; void act(async () => { await api(urlOf(computer), { method: "PATCH", body: JSON.stringify({ membersCanRun }) }); }); }} />
            Members of the team can run tests on it too
          </label>
        </div>
      )}
    </li>
  );
}

const STEPS = [
  { icon: Laptop, title: "Connect", text: "Let your browser open Qualnexa Agent." },
  { icon: ShieldCheck, title: "Allow", text: "Press Allow on this same page." },
  { icon: FolderPlus, title: "Choose the folder", text: "Pick your project and run it from here." },
];

function FirstComputer() {
  return (
    <div className="py-2">
      <ol className="qn-stagger grid gap-5 sm:grid-cols-3">
        {STEPS.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3 sm:flex-col">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]"><Icon size={18} /></span>
            <span><span className="block text-[13.5px] font-semibold">{title}</span><span className="block text-[12.5px] leading-5 text-[var(--text-tertiary)]">{text}</span></span>
          </li>
        ))}
      </ol>
      <div className="mt-6"><ConnectAgent /></div>
    </div>
  );
}

/** Settings → Computers (ADMIN): the ones that run the tests of this published Qualnexa. */
export function ComputersSettings({ onChooseFolder }: { onChooseFolder: () => void }) {
  const [computers, setComputers] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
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

      <Panel title="Computers" description="Your tests run on them, with the code and the tools they have. Choose the folder of a project once, and run it from here."
        actions={computers?.length && !computers.some((computer) => computer.online) && !computers.some((computer) => computer.status === "REVOKED") ? <ConnectAgent /> : undefined}>
        {!computers ? <RowsSkeleton rows={2} /> : computers.length === 0 ? <FirstComputer /> : (
          <ul className="-mx-5 -mb-5 divide-y divide-[var(--hairline)] border-t border-[var(--hairline)]">
            {computers.map((computer) => <ComputerRow key={computer.id} computer={computer} busy={busy} act={act} onChooseFolder={onChooseFolder} />)}
          </ul>
        )}
      </Panel>
    </div>
  );
}
