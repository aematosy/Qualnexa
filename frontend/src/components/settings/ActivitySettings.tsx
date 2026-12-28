import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { formatDateTime } from "../../lib/execution-format";
import { api } from "../../lib/session";
import { Alert, EmptyState, RowsSkeleton, Section, Segmented } from "../ui";
import { Button, StatusChip } from "./settings-ui";

interface SecurityEvent {
  id: string;
  at: string;
  kind: string;
  person?: string;
  detail?: string;
  /** False: of another space, that only the owner of the installation is told. */
  own: boolean;
  app?: AppOperation;
  /** The name of the project, when it is still there. */
  targetName?: string;
}

interface AppOperation { client: string; operation: string; outcome: keyof typeof OUTCOMES; target?: string; scope?: string; protocol?: string; latencyMs?: number; requestId?: string }
interface Facets { clients: string[]; operations: string[] }
type Source = "" | "accounts" | "apps";

const OUTCOMES = { ALLOWED: ["Allowed", "ok"], DENIED: ["Denied", "warn"], LIMITED: ["Limited", "warn"], FAILED: ["Failed", "off"] } as const;
const NO_FILTER = { client: "", operation: "", outcome: "" };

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
  scope: "without that permission",
  not_in_space: "not in this space",
  limit_app: "too many questions of this app in a minute",
  limit_person: "too many questions of this person in a minute",
  limit_space: "too many questions in this space in a minute",
  limit_tool: "too many heavy questions in a minute",
  invalid_input: "the question was not well made",
  tool: "it could not be read",
};

const said = (detail: string) => detail.split(", ").map((word) => WORDS[word] ?? word).join(" · ");

const OPERATIONS: Record<string, string> = { connect: "Connected", connect_again: "Connected again", change_permissions: "Permissions changed", disconnect: "Disconnected", refuse: "Not allowed by the person", allow_code: "May read test code", stop_code: "May not read test code" };
const operationName = (operation: string) => OPERATIONS[operation] ?? operation;

/** `run:<id>` as a person reads it. */
function targetText({ target }: AppOperation, name?: string): string | undefined {
  const [kind, id = ""] = target ? [target.slice(0, target.indexOf(":")), target.slice(target.indexOf(":") + 1)] : [];
  if (!kind) return undefined;
  if (name) return name;
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${id.length > 24 ? `${id.slice(0, 8)}…` : id}`;
}

/** Claude → get_execution → Run 5823abcd → Allowed */
function AppRow({ event, app }: { event: SecurityEvent; app: AppOperation }) {
  const target = targetText(app, event.targetName);
  const run = app.target?.startsWith("run:") && app.outcome === "ALLOWED" ? app.target.slice(4) : undefined;
  const [label, tone] = OUTCOMES[app.outcome];
  const more = [event.person ?? "Unknown person", event.detail ? said(event.detail) : "", app.scope, app.protocol && `MCP ${app.protocol}`, app.latencyMs === undefined ? "" : `${app.latencyMs} ms`].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 items-start gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 text-[13px]">
          <span className="font-medium">{app.client}</span>
          <ArrowRight size={12} className="text-[var(--text-quaternary)]" aria-hidden />
          <span className={app.operation in OPERATIONS ? "" : "font-mono text-[12px]"}>{operationName(app.operation)}</span>
          {target && <><ArrowRight size={12} className="text-[var(--text-quaternary)]" aria-hidden />{run ? <a href={formatRoute({ view: "RUN", executionId: run })} className="text-[var(--accent-strong)] hover:underline">{target}</a> : <span className="break-all">{target}</span>}</>}
        </div>
        {more && <div className="break-words text-[11.5px] leading-4 text-[var(--text-tertiary)]" title={app.requestId ? `Request ${app.requestId}` : undefined}>{more}</div>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <StatusChip tone={tone}>{label}</StatusChip>
        <time dateTime={event.at} className="text-[11.5px] tabular-nums text-[var(--text-tertiary)]">{formatDateTime(event.at)}</time>
      </div>
    </div>
  );
}

/** Settings → Activity: who entered, what changed and what was refused. */
export function ActivitySettings({ owner }: { owner: boolean }) {
  const [events, setEvents] = useState<SecurityEvent[] | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<Source>("");
  const [filter, setFilter] = useState(NO_FILTER);
  const [facets, setFacets] = useState<Facets>({ clients: [], operations: [] });
  const latest = useRef(0);

  const load = useCallback(async (before?: string) => {
    const turn = ++latest.current;
    const query = new URLSearchParams(Object.entries({ source, ...(source === "apps" ? filter : {}), before: before ?? "" }).filter(([, value]) => value));
    setBusy(true);
    setError(null);
    try {
      const page = await api<{ events: SecurityEvent[]; next?: string; facets?: Facets }>(`/api/security/events?${query}`);
      // Another filter was chosen meanwhile.
      if (turn !== latest.current) return;
      if (page.facets) setFacets(page.facets);
      setEvents((shown) => (before ? [...(shown ?? []), ...page.events] : page.events));
      setNext(page.next);
    } catch (cause) {
      if (turn === latest.current) setError(cause instanceof Error ? cause.message : "Unable to load the activity.");
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }, [source, filter]);

  useEffect(() => { void load(); }, [load]);

  if (!events) return error ? <Alert onRetry={() => void load()}>{error}</Alert> : <div className="panel rounded-panel"><RowsSkeleton rows={6} /></div>;

  return (
    <Section
      title="Activity"
      description={owner ? "Sign-ins, changes and AI apps of your space, and who joins or is refused in the others. Kept for 90 days." : "Sign-ins, changes and AI apps of your space. Kept for 90 days."}
      flush
    >
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--hairline)] px-4 py-3">
        <Segmented<Source> label="Show" value={source} onChange={(value) => { setSource(value); setFilter(NO_FILTER); }} options={[{ value: "", label: "All" }, { value: "accounts", label: "Accounts" }, { value: "apps", label: "AI apps" }]} />
        {source === "apps" && ([
          ["client", "Any app", facets.clients.map((value) => [value, value])],
          ["operation", "Any operation", facets.operations.map((value) => [value, operationName(value)])],
          ["outcome", "Any result", Object.entries(OUTCOMES).map(([value, [label]]) => [value, label])],
        ] as [keyof typeof NO_FILTER, string, [string, string][]][]).map(([key, any, options]) => (
          <select key={key} aria-label={any.replace("Any ", "").replace(/^./, (letter) => letter.toUpperCase())} value={filter[key]} onChange={(event) => setFilter({ ...filter, [key]: event.target.value })} className="qn-input animate-fade-in max-w-[190px]">
            <option value="">{any}</option>
            {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        ))}
      </div>
      {events.length === 0 ? <EmptyState title={source === "apps" && Object.values(filter).some(Boolean) ? "Nothing like that" : "Nothing yet"}>{source === "apps" ? "What your AI apps ask appears here." : "Sign-ins and changes will appear here."}</EmptyState> : (
        <ul className="divide-y divide-[var(--hairline)]">
          {events.map((event) => event.app ? <li key={event.id} className="px-4 py-2.5"><AppRow event={event} app={event.app} /></li> : (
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
