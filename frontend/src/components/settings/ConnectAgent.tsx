import { useEffect, useState } from "react";
import { Loader2, Monitor } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";

const ASK_MS = 1_000;
const HELP_MS = 6_000;
/** The browser may be asking whether to open the app, and an Agent that was closed has to start. */
const GIVE_UP_MS = 2 * 60_000;

/** For the Agent to come back to this browser, where the session is, and not to another. */
function browserName(): string {
  const agent = navigator.userAgent;
  return agent.includes("Edg/") ? "edge" : agent.includes("Firefox/") ? "firefox" : agent.includes("Chrome/") ? "chrome" : "safari";
}

/** Connects this computer: Qualnexa Agent asks for the permission, and this same tab shows it. */
export function ConnectAgent({ label = "Connect this computer" }: { label?: string }) {
  const [request, setRequest] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (!request) return;
    const begun = Date.now();
    let timer: number | undefined;
    let stopped = false;
    async function look() {
      const found = await api<{ id?: string }>("/api/runners/pairings/find", { method: "POST", body: JSON.stringify({ request }) }).catch(() => ({ id: undefined }));
      if (stopped) return;
      if (found.id) {
        window.location.hash = formatRoute({ view: "PAIR", pairingId: found.id });
        return;
      }
      if (Date.now() - begun > HELP_MS) setHelp(true);
      if (Date.now() - begun > GIVE_UP_MS) setRequest(null);
      else timer = window.setTimeout(() => void look(), ASK_MS);
    }
    void look();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [request]);

  function connect() {
    const id = crypto.randomUUID();
    setHelp(false);
    setRequest(id);
    window.location.href = `qualnexa://connect?${new URLSearchParams({ request: id, browser: browserName() })}`;
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={connect} className="qn-btn qn-btn-primary">{request ? <Loader2 size={14} className="animate-spin" /> : <Monitor size={14} />}{request ? "Connecting" : label}</button>
      {help && <p role="status" className="animate-fade-in max-w-sm text-[12.5px] leading-5 text-[var(--text-tertiary)]">Nothing happens? Open <strong className="font-medium text-[var(--text-secondary)]">Qualnexa Agent</strong> on this computer and press <strong className="font-medium text-[var(--text-secondary)]">Connect to Qualnexa</strong>.</p>}
    </div>
  );
}
