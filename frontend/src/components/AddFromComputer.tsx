import { useEffect, useRef, useState } from "react";

import type { Computer } from "../types/computer";
import { api } from "../lib/session";
import { FoundProjects } from "./settings/FoundProjects";
import { Alert, RowsSkeleton } from "./ui";

const REFRESH_MS = 2_000;

/** Add project → On my computer: what the connected ones offer. `onAdded` when the chosen one arrives. */
export function AddFromComputer({ onAdded }: { onAdded: (projectId: string) => void }) {
  const [computers, setComputers] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The projects there were when one was added; the new one is the one that is not here. */
  const before = useRef<Set<string> | null>(null);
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
        if (arrived) return added.current(arrived.id);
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

  const offering = computers.filter((computer) => computer.found.length > 0);
  return (
    <div className="space-y-4 text-[13px] leading-5">
      {offering.map((computer) => (
        <div key={computer.id}>
          <h3 className="mb-2 font-medium">Found on {computer.name}</h3>
          <FoundProjects computer={computer} onAdding={() => { before.current ??= new Set(computers.flatMap((item) => item.projects.map((project) => project.id))); }} />
        </div>
      ))}
      <div className="space-y-2 text-[var(--text-tertiary)]">
        {computers.length === 0 ? <p>Connect the computer once, from Settings → Computers. Then you choose here which of its projects to add.</p> : !computers.some((computer) => computer.online) ? <p>No computer is on now. Turn on the one that has the tests to add more.</p> : (
          <>
            <p>{offering.length > 0 ? "Is another one missing? Share its folder with this line, in the Qualnexa folder of that computer:" : "To choose projects from here, share the folder where you keep them with this line, in the Qualnexa folder of that computer:"}</p>
            <code className="block overflow-x-auto rounded-control bg-[var(--fill-quinary)] px-3 py-2 font-mono text-[12px] text-[var(--text-primary)]">npm run runner -- add "/path/to/your/projects"</code>
          </>
        )}
      </div>
    </div>
  );
}
