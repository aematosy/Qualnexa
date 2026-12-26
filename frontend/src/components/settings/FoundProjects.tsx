import { useState } from "react";
import { Loader2, Plus } from "lucide-react";

import type { Computer } from "../../types/computer";
import { api } from "../../lib/session";
import { Alert } from "../ui";

/** The projects that a computer found in its authorized folders, each with its Add button. */
export function FoundProjects({ computer, onAdding }: { computer: Computer; onAdding?: () => void }) {
  const [adding, setAdding] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function add(id: string) {
    setAdding((current) => [...current, id]);
    setError(null);
    try {
      onAdding?.();
      await api(`/api/runners/${encodeURIComponent(computer.id)}/projects`, { method: "POST", body: JSON.stringify({ foundId: id }) });
    } catch (cause) {
      setAdding((current) => current.filter((item) => item !== id));
      setError(cause instanceof Error ? cause.message : "It could not be added.");
    }
  }

  return (
    <>
      {error && <Alert className="mb-2">{error}</Alert>}
      <ul className="max-h-64 divide-y divide-[var(--hairline)] overflow-y-auto rounded-control border border-[var(--hairline)]">
        {computer.found.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{item.name}<span className="font-normal text-[var(--text-tertiary)]"> · {item.frameworks.join(", ")}</span></span>
              <span className="block truncate font-mono text-[11.5px] text-[var(--text-quaternary)]" title={item.path}>{item.path}</span>
            </span>
            <button type="button" aria-label={`Add ${item.name}`} disabled={!computer.online || adding.includes(item.id)} onClick={() => void add(item.id)} className="qn-btn qn-btn-secondary qn-btn-sm">
              {adding.includes(item.id) ? <><Loader2 size={13} className="animate-spin" />Adding</> : <><Plus size={13} />Add</>}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
