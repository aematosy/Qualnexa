import { useEffect, useState } from "react";
import { Monitor } from "lucide-react";

/** Qualnexa Agent, open or not, shows its window and asks for the permission. It takes nothing from the address. */
const OPEN_AGENT = "qualnexa://connect";
const HELP_MS = 4_000;

/** Connects this computer: opens Qualnexa Agent, that opens here the page with Allow. */
export function ConnectAgent({ label = "Connect this computer" }: { label?: string }) {
  const [pressed, setPressed] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    if (!pressed) return;
    // A page cannot know whether the app opened.
    const timer = window.setTimeout(() => setHelp(true), HELP_MS);
    return () => window.clearTimeout(timer);
  }, [pressed]);

  return (
    <div className="space-y-2">
      <a href={OPEN_AGENT} onClick={() => setPressed(true)} className="qn-btn qn-btn-primary"><Monitor size={14} />{label}</a>
      {help && <p role="status" className="animate-fade-in max-w-sm text-[12.5px] leading-5 text-[var(--text-tertiary)]">Did nothing open? Open <strong className="font-medium text-[var(--text-secondary)]">Qualnexa Agent</strong> on this computer and press <strong className="font-medium text-[var(--text-secondary)]">Connect to Qualnexa</strong>.</p>}
    </div>
  );
}
