import {
  useEffect,
  useState,
} from "react";

import {
  ArrowLeft,
  Inbox,
  Loader2,
  Mail,
  RefreshCw,
} from "lucide-react";

interface StoredMail {
  to: string;
  subject: string;
  text: string;
  createdAt: string;
}

const ACTIONS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /#\/auth\/verify\?token=/, label: "Activate account" },
  { pattern: /#\/auth\/invite\?token=/, label: "Accept invitation" },
  { pattern: /#\/auth\/reset\?token=/, label: "Choose a new password" },
];

/** The in-app link of an email (same origin as this page, whatever FRONTEND_URL says). */
function actionOf(mail: StoredMail): { label: string; href: string } | undefined {
  const url = /(https?:\/\/\S+)/.exec(mail.text.split("\n").find((line) => ACTIONS.some((action) => action.pattern.test(line))) ?? "")?.[1];
  const action = ACTIONS.find((item) => url && item.pattern.test(url));
  if (!url || !action) return undefined;
  return { label: action.label, href: url.slice(url.indexOf("#")) };
}

/**
 * Development only: the emails Qualnexa would have sent while no email
 * provider is configured (the backend refuses this list in production).
 */
export function DevMailbox() {
  const [mails, setMails] = useState<StoredMail[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    void fetch("/api/auth/dev-mailbox", { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 404 ? "The dev mailbox is only available in development." : `Request failed (${response.status}).`);
        setMails((await response.json()) as StoredMail[]);
      })
      .catch((cause: Error) => setError(cause.message));
  };

  useEffect(load, []);

  return (
    <div className="mx-auto min-h-screen max-w-2xl px-6 py-12">
      <a href="#/login" className="mb-6 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--accent-strong)]"><ArrowLeft size={13} />Back to sign in</a>
      <div className="mb-2 flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-control bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]"><Inbox size={19} /></span>
        <div className="flex-1">
          <h1 className="text-[22px] font-semibold tracking-tight">Dev mailbox</h1>
          <p className="text-[12.5px] text-[var(--text-tertiary)]">No email provider is configured, so Qualnexa keeps its emails here instead of sending them. An administrator can connect Resend in Settings → Email.</p>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-control border border-[var(--hairline-strong)] px-3 py-2 text-[12px] font-semibold"><RefreshCw size={13} />Refresh</button>
      </div>

      {error && <div className="mt-6 rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>}
      {!mails && !error && <div className="mt-8 flex items-center gap-2 text-[13px] text-[var(--text-quaternary)]"><Loader2 size={15} className="animate-spin" />Loading…</div>}
      {mails?.length === 0 && <div className="mt-8 rounded-control border border-dashed border-[var(--hairline-strong)] px-4 py-10 text-center text-[13px] text-[var(--text-tertiary)]">No emails yet. Emails are kept in memory until the backend restarts.</div>}

      <ul className="mt-6 space-y-2.5">
        {mails?.map((mail, index) => {
          const action = actionOf(mail);
          // Newest first: an older email of the same kind to the same person was replaced.
          const replaced = Boolean(action) && mails.slice(0, index).some((other) => other.to === mail.to && actionOf(other)?.label === action?.label);
          return (
            <li key={`${mail.createdAt}-${index}`} className="flex items-center gap-3 rounded-control border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3">
              <Mail size={16} className="shrink-0 text-[var(--text-quaternary)]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{mail.subject}</div>
                <div className="text-[11.5px] text-[var(--text-tertiary)]">To {mail.to} · {new Date(mail.createdAt).toLocaleString()}{index === 0 ? " · latest" : ""}</div>
              </div>
              {action && (replaced
                ? <span className="shrink-0 text-[11.5px] text-[var(--text-quaternary)]">Replaced by a newer email</span>
                : <a href={action.href} className="shrink-0 rounded-control bg-[var(--accent-fill)] px-3.5 py-2 text-[12px] font-semibold text-white">{action.label}</a>)}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-[11.5px] text-[var(--text-quaternary)]">Each link works once; a newer email of the same kind replaces the previous ones.</p>
    </div>
  );
}
