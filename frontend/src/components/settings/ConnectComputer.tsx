import { useState } from "react";
import { Loader2, Monitor } from "lucide-react";

import { setupCommand } from "../../lib/project-source";
import { api } from "../../lib/session";
import { Alert } from "../ui";
import { CopyField } from "./settings-ui";

const REPOSITORY = "https://github.com/aematosy/Qualnexa.git";

interface Code { code: string; expiresAt: string }

/** The only step outside the page, once per computer: a web page cannot run programs on it by itself. */
export function ConnectComputer({ label = "Connect this computer" }: { label?: string }) {
  const [code, setCode] = useState<Code | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      setCode(await api<Code>("/api/runners/codes", { method: "POST" }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code could not be created.");
    } finally {
      setBusy(false);
    }
  }

  if (!code) {
    return (
      <div>
        {error && <Alert className="mb-3">{error}</Alert>}
        <button type="button" disabled={busy} onClick={() => void ask()} className="qn-btn qn-btn-primary">{busy ? <Loader2 size={14} className="animate-spin" /> : <Monitor size={14} />}{label}</button>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-[13px] leading-5">
      <CopyField label="Paste this in a terminal, in the Qualnexa folder of that computer" value={setupCommand(window.location.origin, code.code)} />
      <p className="flex items-center gap-2 text-[var(--text-secondary)]" role="status"><Loader2 size={14} className="shrink-0 animate-spin text-[var(--accent-strong)]" />Waiting for the computer. This page notices when it connects.</p>
      <p className="text-[12px] text-[var(--text-tertiary)]">Only once: later it starts by itself with the computer. The code expires at {new Date(code.expiresAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}. <button type="button" disabled={busy} onClick={() => void ask()} className="font-medium text-[var(--accent-strong)]">New code</button></p>
      <details>
        <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--text-secondary)]">That computer does not have the Qualnexa folder</summary>
        <div className="mt-2 space-y-2">
          <p className="text-[12.5px] text-[var(--text-tertiary)]">Install Node.js 22.5 or later and Git, and run these lines first, one by one. They work on macOS, Windows and Linux.</p>
          <CopyField label="Download" value={`git clone ${REPOSITORY}`} />
          <CopyField label="Enter the folder" value="cd Qualnexa" />
          <CopyField label="Prepare" value="npm --prefix backend install" />
        </div>
      </details>
    </div>
  );
}
