import { useCallback, useEffect, useState } from "react";

import { formatDateTime } from "../../lib/execution-format";
import { api } from "../../lib/session";
import { Alert, EmptyState, RowsSkeleton, Section } from "../ui";
import { Button } from "./settings-ui";

interface SecurityEvent {
  id: string;
  at: string;
  kind: string;
  person?: string;
  detail?: string;
  /** False: of another space, that only the owner of the installation is told. */
  own: boolean;
}

const TITLES: Record<string, string> = {
  SIGN_IN: "Signed in",
  SIGN_IN_FAILED: "Sign-in refused",
  ACCOUNT_CREATED: "Account created",
  INVITATION_SENT: "Invitation sent",
  INVITATION_CANCELLED: "Invitation cancelled",
  PROVIDER_CONNECTED: "Sign-in method connected",
  PROVIDER_DISCONNECTED: "Sign-in method disconnected",
  PASSWORD_CHANGED: "Password changed",
  MEMBER_CHANGED: "Access changed",
  COMPUTER_CONNECTED: "Computer connected",
  COMPUTER_DISCONNECTED: "Computer disconnected",
  KEY_CREATED: "Project key created",
  KEY_REVOKED: "Project key revoked",
  SETTINGS_CHANGED: "Settings changed",
  LIMIT_REACHED: "Limit reached",
};

const WORDS: Record<string, string> = {
  google: "Google",
  github: "GitHub",
  password: "Password",
  invalid_credentials: "wrong email or password",
  unverified: "email not verified",
  disabled: "account disabled",
  not_invited: "not invited",
  oauth_link: "the email already has an account",
  oauth_email: "no verified email",
  oauth_failed: "the provider did not answer well",
  invalid_invitation: "invitation not valid",
};

const said = (detail: string) => detail.split(", ").map((word) => WORDS[word] ?? word).join(" · ");

/** Settings → Activity: who entered, what changed and what was refused. */
export function ActivitySettings({ owner }: { owner: boolean }) {
  const [events, setEvents] = useState<SecurityEvent[] | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    setError(null);
    try {
      const page = await api<{ events: SecurityEvent[]; next?: string }>(`/api/security/events${before ? `?before=${encodeURIComponent(before)}` : ""}`);
      setEvents((shown) => (before ? [...(shown ?? []), ...page.events] : page.events));
      setNext(page.next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the activity.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (!events) return error ? <Alert onRetry={() => void load()}>{error}</Alert> : <div className="panel rounded-panel"><RowsSkeleton rows={6} /></div>;

  return (
    <Section
      title="Activity"
      description={owner ? "Sign-ins and changes of your space, and who joins or is refused in the others. Kept for 90 days." : "Sign-ins and changes of your space. Kept for 90 days."}
      flush
    >
      {events.length === 0 ? <EmptyState title="Nothing yet">Sign-ins and changes will appear here.</EmptyState> : (
        <ul className="divide-y divide-[var(--hairline)]">
          {events.map((event) => (
            <li key={event.id} className="grid gap-x-6 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_130px] sm:items-center">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{TITLES[event.kind] ?? event.kind}</div>
                {event.detail && <div className="break-words text-[11.5px] leading-4 text-[var(--text-tertiary)]">{said(event.detail)}</div>}
              </div>
              <div className="min-w-0">
                <div className="truncate text-[12.5px] text-[var(--text-secondary)]" title={event.person}>{event.person ?? "Unknown person"}</div>
                {!event.own && event.person && <div className="text-[11.5px] leading-4 text-[var(--text-tertiary)]">Another space</div>}
              </div>
              <time dateTime={event.at} className="text-[12px] tabular-nums text-[var(--text-tertiary)] sm:text-right">{formatDateTime(event.at)}</time>
            </li>
          ))}
        </ul>
      )}
      {error && <div className="p-4"><Alert onRetry={() => void load(next)}>{error}</Alert></div>}
      {next && !error && <div className="border-t border-[var(--hairline)] p-3 text-center"><Button disabled={busy} onClick={() => void load(next)}>{busy ? "Loading…" : "Show more"}</Button></div>}
    </Section>
  );
}
