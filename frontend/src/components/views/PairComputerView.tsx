import { useCallback, useEffect, useState } from "react";
import { Loader2, Monitor } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { systemOf } from "../../lib/computers";
import { api } from "../../lib/session";
import { Button, Panel } from "../settings/settings-ui";
import { Alert, RowsSkeleton } from "../ui";

interface Pairing {
  name: string;
  platform: string;
  arch: string;
  agentVersion: string;
  engineVersion?: string;
  status: "PENDING" | "AUTHORIZED" | "DENIED" | "EXPIRED";
  expiresAt: string;
}

const COMPUTERS = formatRoute({ view: "SETTINGS", tab: "COMPUTERS" });
const ENDED = {
  AUTHORIZED: "This computer is connected. Qualnexa Agent goes on in the background: choose here the folder of your tests.",
  DENIED: "It was not allowed. You can close this page.",
  EXPIRED: "This request expired. Press Try Again in Qualnexa Agent.",
};

/** The page that Qualnexa Agent opens: someone of the team allows its computer, or not. */
export function PairComputerView({ pairingId, canAllow, onChooseFolder }: { pairingId: string; canAllow: boolean; onChooseFolder: () => void }) {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/runners/pairings/${encodeURIComponent(pairingId)}`;

  const load = useCallback(async () => {
    try {
      setPairing(await api<Pairing>(url));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request could not be loaded.");
    }
  }, [url]);

  useEffect(() => { if (canAllow) void load(); }, [canAllow, load]);

  const waiting = pairing?.status === "PENDING";
  const expiresAt = pairing?.expiresAt;
  useEffect(() => {
    if (!waiting || !expiresAt) return;
    const timer = window.setTimeout(() => void load(), Math.max(1_000, Date.parse(expiresAt) - Date.now() + 500));
    return () => window.clearTimeout(timer);
  }, [waiting, expiresAt, load]);

  async function answer(action: "allow" | "deny") {
    setBusy(true);
    try {
      await api(`${url}/${action}`, { method: "POST" });
      setPairing((current) => current && { ...current, status: action === "allow" ? "AUTHORIZED" : "DENIED" });
      setError(null);
      if (action === "allow") onChooseFolder();
    } catch (cause) {
      // It may have expired, or someone else answered: show how it is now.
      await load();
      setError(cause instanceof Error ? cause.message : "It could not be done.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg">
      <Panel title="Connect a computer">
        {!canAllow ? <p className="text-[13px] leading-5">Only an administrator of this Qualnexa can connect a computer. Ask one to do it, or sign in with an administrator account and press Connect again in Qualnexa Agent.</p>
          : !pairing ? (error ? <Alert className="">{error}</Alert> : <RowsSkeleton rows={2} />) : (
            <div className="space-y-4 text-[13px] leading-5">
              {error && waiting && <Alert className="">{error}</Alert>}
              <div className="flex items-center gap-3">
                <Monitor size={20} className="shrink-0 text-[var(--text-tertiary)]" />
                <div className="min-w-0">
                  <p className="break-words text-[14px] font-semibold">{pairing.name}</p>
                  <p className="text-[var(--text-tertiary)]">{systemOf(pairing)} · Agent {pairing.agentVersion}{pairing.engineVersion && ` · Engine ${pairing.engineVersion}`}</p>
                </div>
              </div>
              {pairing.status === "PENDING" ? (
                <>
                  <p>Allow it only if you just pressed <strong>Connect</strong> on this computer. If someone sent you this link, do not allow it.</p>
                  <p className="text-[var(--text-tertiary)]">Your team will see its name, its system, whether it is on and the tools it has. It only reads the folders you choose, and sends the names of their tests and the results of each run. Your code stays on it: a test is only read when someone who can run it opens it.</p>
                  <div className="flex gap-2">
                    <Button tone="primary" disabled={busy} onClick={() => void answer("allow")}>{busy && <Loader2 size={14} className="animate-spin" />}Allow</Button>
                    <Button disabled={busy} onClick={() => void answer("deny")}>Don’t allow</Button>
                  </div>
                </>
              ) : (
                <>
                  <p role="status">{ENDED[pairing.status]}</p>
                  <div className="flex gap-2">
                    {pairing.status === "AUTHORIZED" && <Button tone="primary" onClick={onChooseFolder}>Choose a folder</Button>}
                    <a href={COMPUTERS} className="qn-btn qn-btn-secondary">See the computers</a>
                  </div>
                </>
              )}
            </div>
          )}
      </Panel>
    </div>
  );
}
