import { useState } from "react";
import { Loader2, Monitor } from "lucide-react";

import { allowAddress, setupCommand } from "../../lib/project-source";
import { api } from "../../lib/session";
import { Alert } from "../ui";
import { CopyField } from "./settings-ui";

const REPOSITORY = "https://github.com/aematosy/Qualnexa.git";

interface Code { code: string; expiresAt: string }

/** Once per computer: the Qualnexa of that computer asks its user for permission and leaves its runner working. */
export function ConnectComputer({ label = "Connect this computer" }: { label?: string }) {
  const [code, setCode] = useState<Code | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    // Now, not after waiting for the code: a browser only opens a tab at the moment of the click.
    const tab = window.open("", "_blank");
    setBusy(true);
    setError(null);
    try {
      const created = await api<Code>("/api/runners/codes", { method: "POST" });
      setCode(created);
      if (tab) {
        tab.opener = null;
        tab.location.replace(allowAddress(window.location.origin, created.code));
      }
    } catch (cause) {
      tab?.close();
      setError(cause instanceof Error ? cause.message : "The computer could not be connected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-[13px] leading-5">
      {error && <Alert className="">{error}</Alert>}
      {!code ? (
        <>
          <button type="button" disabled={busy} onClick={() => void connect()} className="qn-btn qn-btn-primary">{busy ? <Loader2 size={14} className="animate-spin" /> : <Monitor size={14} />}{label}</button>
          <p className="text-[12px] text-[var(--text-tertiary)]">Do it on the computer that has your tests, with Qualnexa open on it. Only the first time: later it does not need to be open.</p>
        </>
      ) : (
        <>
          <p className="flex items-start gap-2 font-medium" role="status"><Loader2 size={14} className="mt-[3px] shrink-0 animate-spin text-[var(--accent-strong)]" />Press Allow in the tab that opened. This page notices when it connects.</p>
          <p className="text-[12.5px] text-[var(--text-tertiary)]">No tab, or it expired? <button type="button" disabled={busy} onClick={() => void connect()} className="font-medium text-[var(--accent-strong)]">Open it again</button></p>
          <details>
            <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--text-secondary)]">The tab says that the page cannot be reached</summary>
            <div className="mt-2 space-y-2 text-[12.5px] text-[var(--text-tertiary)]">
              <p>Qualnexa is not open on this computer. In a terminal, in its folder:</p>
              <CopyField label="Open Qualnexa" value="npm run dev" />
              <p>Wait a few seconds and press “Open it again”.</p>
              <p className="pt-1">If this computer does not have it yet, install Node.js 22.5 or later and Git, and run these lines before, one by one:</p>
              <CopyField label="Download" value={`git clone ${REPOSITORY}`} />
              <CopyField label="Enter the folder" value="cd Qualnexa" />
              <CopyField label="Prepare" value="npm install" />
              <CopyField label="Prepare its server" value="npm --prefix backend install" />
              <CopyField label="Prepare its page" value="npm --prefix frontend install" />
            </div>
          </details>
          <details>
            <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--text-secondary)]">Connect it with a command instead</summary>
            <div className="mt-2"><CopyField label="In a terminal, in the Qualnexa folder of that computer" value={setupCommand(window.location.origin, code.code)} /></div>
          </details>
        </>
      )}
    </div>
  );
}
