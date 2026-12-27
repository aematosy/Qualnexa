import { useEffect, useRef, useState } from "react";

import { FolderOpen, Loader2 } from "lucide-react";

import type { Computer } from "../types/computer";
import { api } from "../lib/session";
import { FoundProjects } from "./settings/FoundProjects";
import { Alert, RowsSkeleton } from "./ui";

const REFRESH_MS = 1_500;
const EXPLORER: Record<string, string> = { darwin: "Finder", win32: "the File Explorer" };

/** Why its file explorer cannot be opened yet. */
function notReady({ agentVersion, engine }: Computer): string {
  if (!agentVersion) return "Connecting, or it needs the latest Qualnexa";
  return engine === "ERROR" ? "Its engine is not running: press Retry in Qualnexa Agent" : "Getting ready. If it stays like this, update Qualnexa Agent on it";
}

/** Opens the file explorer of a computer. `asked` is the window this dialog opened, not an earlier one. */
function ChooseFolder({ computer, asked, onAsked }: { computer: Computer; asked: string | undefined; onAsked: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choice = asked !== undefined && computer.choosing?.id === asked ? computer.choosing : undefined;
  const open = asked !== undefined && (!choice || choice.status === "OPEN");
  const reading = choice?.status === "ADDED";
  const explorer = EXPLORER[computer.platform] ?? "the file explorer";

  async function choose() {
    setBusy(true);
    setError(null);
    try {
      onAsked((await api<{ id: string }>(`/api/runners/${encodeURIComponent(computer.id)}/folder`, { method: "POST" })).id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The window could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  const problem = error ?? (choice?.status === "FAILED" ? choice.message ?? "The folder could not be added." : null);
  return (
    <div>
      {problem && <Alert className="mb-2">{problem}</Alert>}
      <button type="button" disabled={busy || open || reading || !computer.choosesFolders} onClick={() => void choose()}
        className="flex w-full items-center gap-3 rounded-control border border-dashed border-[var(--hairline-heavy)] px-4 py-5 text-left transition-colors enabled:hover:border-[var(--accent-fill)] enabled:hover:bg-[var(--accent-soft-surface)]">
        {busy || open || reading ? <Loader2 size={20} className="shrink-0 animate-spin text-[var(--accent-strong)]" /> : <FolderOpen size={20} className="shrink-0 text-[var(--text-tertiary)]" />}
        <span className="min-w-0 flex-1" role="status">
          <span className="block text-[13px] font-medium">{open ? `Choose the folder in the window that opened on ${computer.name}` : reading ? "Reading the project" : `Choose a folder on ${computer.name}`}</span>
          <span className="block text-[12px] text-[var(--text-tertiary)]">{!computer.choosesFolders ? notReady(computer) : open ? "If you do not see it, look behind this window" : choice?.status === "CANCELLED" ? "No folder was chosen. Try again when you want" : choice?.status === "SEVERAL" ? "It has several projects: add the ones you want below, or choose another folder" : `Opens ${explorer}. One project, or the folder with all of them`}</span>
        </span>
      </button>
    </div>
  );
}

/** Add project → On my computer: what the connected ones offer. `onAdded` when the chosen one arrives. */
export function AddFromComputer({ onAdded }: { onAdded: (projectId: string) => void }) {
  const [computers, setComputers] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The projects there were when one was added; the new one is the one that is not here. */
  const before = useRef<Set<string> | null>(null);
  const [asked, setAsked] = useState<Record<string, string>>({});
  const askedNow = useRef(asked);
  useEffect(() => { askedNow.current = asked; }, [asked]);
  const added = useRef(onAdded);
  useEffect(() => { added.current = onAdded; }, [onAdded]);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function load() {
      try {
        const items = await api<Computer[]>("/api/runners");
        if (stopped) return;
        setComputers(items);
        setError(null);
        const arrived = before.current && items.flatMap((item) => item.projects).find((project) => !before.current?.has(project.id));
        // The chosen folder may be of a project that was already here.
        const chosen = items.find((item) => item.choosing?.id === askedNow.current[item.id])?.choosing?.projectId;
        const project = arrived?.id ?? chosen;
        if (project) return added.current(project);
      } catch (cause) {
        if (stopped) return;
        setError(cause instanceof Error ? cause.message : "The computers could not be loaded.");
      }
      timer = window.setTimeout(() => void load(), REFRESH_MS);
    }
    void load();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);

  if (error) return <Alert className="">{error}</Alert>;
  if (!computers) return <RowsSkeleton rows={2} />;

  const online = computers.filter((computer) => computer.online);
  const offering = computers.filter((computer) => computer.found.length > 0);
  return (
    <div className="space-y-4 text-[13px] leading-5">
      {online.map((computer) => <ChooseFolder key={computer.id} computer={computer} asked={asked[computer.id]} onAsked={(id) => setAsked((current) => ({ ...current, [computer.id]: id }))} />)}
      {offering.map((computer) => (
        <div key={computer.id}>
          <h3 className="mb-2 font-medium">Found on {computer.name}</h3>
          <FoundProjects computer={computer} onAdding={() => { before.current ??= new Set(computers.flatMap((item) => item.projects.map((project) => project.id))); }} />
        </div>
      ))}
      {online.length === 0 && (
        <p role="status" className="flex items-start gap-3 rounded-control border border-dashed border-[var(--hairline-heavy)] px-4 py-5">
          <Loader2 size={20} className="shrink-0 animate-spin text-[var(--text-tertiary)]" />
          <span>
            <span className="block font-medium">{computers.length === 0 ? "Waiting for your computer" : `Waiting for ${computers.map((computer) => computer.name).join(", ")}`}</span>
            <span className="block text-[12px] text-[var(--text-tertiary)]">Open Qualnexa Agent on the one that has your tests{computers.length === 0 && <> and press <strong className="font-medium">Connect to Qualnexa</strong></>}. It appears here by itself.</span>
          </span>
        </p>
      )}
    </div>
  );
}
