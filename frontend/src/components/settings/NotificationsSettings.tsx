import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  Bell,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";

import {
  api,
} from "../../lib/session";

import {
  NO_VALUE,
} from "../../lib/test-key";

import {
  Button,
  Panel,
  StatusChip,
  relativeTime,
} from "./settings-ui";

type ChannelType = "SLACK" | "TEAMS" | "EMAIL";
type EventId = "EXECUTION_FAILED" | "REGRESSION" | "NEW_FLAKY" | "PASS_RATE_DROP" | "RECOVERED";
type Origin = "LOCAL" | "CI";

interface Channel { id: string; type: ChannelType; name: string; enabled: boolean; hint?: string; recipients?: string[]; createdAt: string }
interface Rule {
  id: string; name: string; enabled: boolean; events: EventId[];
  filters: { projectIds: string[]; environments: string[]; branches: string[]; origins: Origin[] };
  passRateThreshold: number | null; channelIds: string[]; includeAi: boolean;
}
interface Delivery {
  id: string; ruleName?: string; channelName?: string; channelType?: ChannelType; event: string; kind: "ALERT" | "AI_FOLLOW_UP" | "TEST";
  executionId?: string; status: "SENT" | "FAILED" | "SUPPRESSED" | "SKIPPED"; attempts: number; error?: string; summary: string; createdAt: string;
}
interface ProjectOption { id: string; name: string }

const EVENTS: Array<{ id: EventId; label: string; help: string }> = [
  { id: "EXECUTION_FAILED", label: "Execution failed", help: "FAILED, ERROR or TIMEOUT" },
  { id: "REGRESSION", label: "Regression", help: "Passed in the previous run of the same environment and branch, fails now" },
  { id: "NEW_FLAKY", label: "New unstable test", help: "Starts alternating pass and fail" },
  { id: "PASS_RATE_DROP", label: "Pass-rate drop", help: "7-day pass rate crosses below the threshold" },
  { id: "RECOVERED", label: "Back to green", help: "Passes after a failed run" },
];

const CHANNEL_META: Record<ChannelType, { label: string; icon: ReactNode; placeholder: string; help: string; docs: string }> = {
  SLACK: { label: "Slack", icon: <MessageSquare size={16} />, placeholder: "https://hooks.slack.com/services/…", help: "Slack → Apps → Incoming Webhooks → Add to a channel, then copy the webhook URL.", docs: "https://api.slack.com/messaging/webhooks" },
  TEAMS: { label: "Microsoft Teams", icon: <MessageSquare size={16} />, placeholder: "https://…logic.azure.com/workflows/… or …webhook.office.com/…", help: "Teams → channel ⋯ → Workflows → “Post to a channel when a webhook request is received”, then copy its URL.", docs: "https://support.microsoft.com/office/create-incoming-webhooks-with-workflows-for-microsoft-teams-8ae491c7-0394-4861-ba59-055e33f75498" },
  EMAIL: { label: "Email", icon: <Mail size={16} />, placeholder: "qa-lead@company.com, dev@company.com", help: "Uses the email delivery of Settings → Email (Resend, or the dev mailbox in development).", docs: "" },
};

const STATUS_TONE: Record<Delivery["status"], "ok" | "warn" | "off" | "info"> = { SENT: "ok", FAILED: "warn", SUPPRESSED: "off", SKIPPED: "info" };

const input = "h-9 w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[12.5px] outline-none focus:border-[var(--accent-strong)]";

function Chips({ values, onChange, suggestions, placeholder, format }: { values: string[]; onChange: (values: string[]) => void; suggestions: string[]; placeholder: string; format?: (value: string) => string }) {
  const [draft, setDraft] = useState("");
  const add = (value: string) => {
    const clean = value.trim();
    if (clean && !values.includes(clean)) onChange([...values, clean]);
    setDraft("");
  };
  const listId = `chips-${placeholder.replace(/\W/g, "")}`;
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-2 py-1">
      {values.map((value) => (
        <span key={value} className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft-surface)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--accent-strong)]">
          {format ? format(value) : value}
          <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((item) => item !== value))}><X size={11} /></button>
        </span>
      ))}
      <input
        list={listId}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); add(draft); } }}
        onBlur={() => add(draft)}
        placeholder={values.length === 0 ? placeholder : ""}
        className="h-7 min-w-[120px] flex-1 bg-transparent text-[12.5px] outline-none"
      />
      <datalist id={listId}>{suggestions.filter((item) => !values.includes(item)).map((item) => <option key={item} value={item}>{format ? format(item) : item}</option>)}</datalist>
    </div>
  );
}

function ChannelEditor({ channel, onDone }: { channel?: Channel; onDone: (message?: string) => void }) {
  const [type, setType] = useState<ChannelType>(channel?.type ?? "SLACK");
  const [name, setName] = useState(channel?.name ?? "");
  const [url, setUrl] = useState("");
  const [recipients, setRecipients] = useState(channel?.recipients?.join(", ") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = CHANNEL_META[type];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const list = recipients.split(/[\s,;]+/).filter(Boolean);
      const body = type === "EMAIL" ? { name, recipients: list } : { name, ...(url ? { url } : {}) };
      if (channel) await api(`/api/notifications/channels/${channel.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api("/api/notifications/channels", { method: "POST", body: JSON.stringify({ type, ...body }) });
      onDone(channel ? "Channel updated." : "Channel added. Send a test to check it.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the channel.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-[14px] border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]/40 p-4">
      {!channel && (
        <div className="flex gap-2">
          {(Object.keys(CHANNEL_META) as ChannelType[]).map((item) => (
            <button key={item} type="button" onClick={() => setType(item)} className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[12.5px] font-semibold ${type === item ? "border-[var(--accent-strong)] bg-[var(--surface)] text-[var(--accent-strong)]" : "border-[var(--hairline-strong)] text-[var(--text-secondary)]"}`}>{CHANNEL_META[item].icon}{CHANNEL_META[item].label}</button>
          ))}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
        <input className={input} value={name} onChange={(event) => setName(event.target.value)} placeholder="Name (e.g. #qa-alerts)" maxLength={80} />
        {type === "EMAIL"
          ? <input className={input} value={recipients} onChange={(event) => setRecipients(event.target.value)} placeholder={meta.placeholder} />
          : <input className={`${input} font-mono`} type="password" autoComplete="off" value={url} onChange={(event) => setUrl(event.target.value)} placeholder={channel ? `Saved ${channel.hint ?? ""} · paste a new URL to replace it` : meta.placeholder} />}
      </div>
      <p className="text-[11.5px] text-[var(--text-tertiary)]">{meta.help} {meta.docs && <a href={meta.docs} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-strong)]">How<ExternalLink size={10} /></a>} {type !== "EMAIL" && "The URL is stored encrypted and never shown again."}</p>
      {error && <div className="flex items-center gap-2 text-[12px] text-[var(--badge-red-text)]"><TriangleAlert size={13} />{error}</div>}
      <div className="flex justify-end gap-2">
        <Button onClick={() => onDone()}>Cancel</Button>
        <Button tone="primary" disabled={busy || !name.trim() || (!channel && type !== "EMAIL" && !url) || (type === "EMAIL" && !recipients.trim())} onClick={() => void save()}>{busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}{channel ? "Save" : "Add channel"}</Button>
      </div>
    </div>
  );
}

function RuleEditor({ rule, channels, projects, facets, onDone }: { rule?: Rule; channels: Channel[]; projects: ProjectOption[]; facets: { environments: string[]; branches: string[] }; onDone: (message?: string) => void }) {
  const [draft, setDraft] = useState<Omit<Rule, "id">>(rule ?? {
    name: "", enabled: true, events: ["EXECUTION_FAILED", "REGRESSION"],
    filters: { projectIds: [], environments: [], branches: [], origins: [] },
    passRateThreshold: 0.8, channelIds: channels[0] ? [channels[0].id] : [], includeAi: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const setFilters = (patch: Partial<Rule["filters"]>) => setDraft({ ...draft, filters: { ...draft.filters, ...patch } });

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = { ...draft, passRateThreshold: draft.events.includes("PASS_RATE_DROP") ? draft.passRateThreshold : null };
      if (rule) await api(`/api/notifications/rules/${rule.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api("/api/notifications/rules", { method: "POST", body: JSON.stringify(body) });
      onDone(rule ? "Rule updated." : "Rule created.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the rule.");
    } finally {
      setBusy(false);
    }
  }

  const label = "mb-1.5 block text-[11.5px] font-semibold text-[var(--text-secondary)]";

  return (
    <div className="space-y-4 rounded-[14px] border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]/40 p-4">
      <input className={input} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Rule name (e.g. Release regressions)" maxLength={80} />

      <div>
        <span className={label}>When</span>
        <div className="flex flex-wrap gap-1.5">
          {EVENTS.map((event) => (
            <button key={event.id} type="button" title={event.help} onClick={() => setDraft({ ...draft, events: toggle(draft.events, event.id) })} className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition ${draft.events.includes(event.id) ? "border-[var(--accent-strong)] bg-[var(--accent-strong)] text-white" : "border-[var(--hairline-strong)] bg-[var(--surface)] text-[var(--text-secondary)]"}`}>{event.label}</button>
          ))}
        </div>
        {draft.events.includes("PASS_RATE_DROP") && (
          <label className="mt-2 flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            Threshold
            <input type="number" min={1} max={100} value={Math.round((draft.passRateThreshold ?? 0.8) * 100)} onChange={(event) => setDraft({ ...draft, passRateThreshold: Math.min(100, Math.max(1, Number(event.target.value))) / 100 })} className="h-8 w-20 rounded-[9px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-2 text-[12.5px]" />%
          </label>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className={label}>Projects (all if empty)</span>
          <Chips values={draft.filters.projectIds} onChange={(projectIds) => setFilters({ projectIds })} suggestions={projects.map((project) => project.id)} placeholder="Any project" format={(id) => projects.find((project) => project.id === id)?.name ?? id} />
        </label>
        <div>
          <span className={label}>Origin</span>
          <div className="flex gap-1.5">
            {(["LOCAL", "CI"] as Origin[]).map((origin) => (
              <button key={origin} type="button" onClick={() => setFilters({ origins: toggle(draft.filters.origins, origin) })} className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${draft.filters.origins.includes(origin) ? "border-[var(--accent-strong)] bg-[var(--accent-strong)] text-white" : "border-[var(--hairline-strong)] bg-[var(--surface)] text-[var(--text-secondary)]"}`}>{origin === "LOCAL" ? "Runs from Qualnexa" : "CI publications"}</button>
            ))}
            {draft.filters.origins.length === 0 && <span className="self-center text-[11.5px] text-[var(--text-quaternary)]">both</span>}
          </div>
        </div>
        <label className="block">
          <span className={label}>Environments (all if empty)</span>
          <Chips values={draft.filters.environments} onChange={(environments) => setFilters({ environments })} suggestions={[...facets.environments, NO_VALUE]} placeholder="staging, qa…" format={(value) => (value === NO_VALUE ? "no environment" : value)} />
        </label>
        <label className="block">
          <span className={label}>Branches (all if empty, * allowed)</span>
          <Chips values={draft.filters.branches} onChange={(branches) => setFilters({ branches })} suggestions={[...facets.branches, "release/*", "main"]} placeholder="main, release/*…" />
        </label>
      </div>

      <div>
        <span className={label}>Send to</span>
        {channels.length === 0 ? <p className="text-[12px] text-[var(--text-tertiary)]">Add a channel first.</p> : (
          <div className="flex flex-wrap gap-1.5">
            {channels.map((channel) => (
              <button key={channel.id} type="button" onClick={() => setDraft({ ...draft, channelIds: toggle(draft.channelIds, channel.id) })} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold ${draft.channelIds.includes(channel.id) ? "border-[var(--accent-strong)] bg-[var(--accent-strong)] text-white" : "border-[var(--hairline-strong)] bg-[var(--surface)] text-[var(--text-secondary)]"}`}>{CHANNEL_META[channel.type].icon}{channel.name}</button>
            ))}
          </div>
        )}
      </div>

      <label className="flex items-center gap-2.5 text-[12.5px]">
        <input type="checkbox" checked={draft.includeAi} onChange={(event) => setDraft({ ...draft, includeAi: event.target.checked })} />
        <Sparkles size={14} className="text-[var(--accent-strong)]" />Include the AI analysis (sent as a follow-up when the triage of a failed run finishes)
      </label>

      {error && <div className="flex items-center gap-2 text-[12px] text-[var(--badge-red-text)]"><TriangleAlert size={13} />{error}</div>}
      <div className="flex justify-end gap-2">
        <Button onClick={() => onDone()}>Cancel</Button>
        <Button tone="primary" disabled={busy || !draft.name.trim() || draft.events.length === 0 || draft.channelIds.length === 0} onClick={() => void save()}>{busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}{rule ? "Save rule" : "Create rule"}</Button>
      </div>
    </div>
  );
}

/** Settings → Notifications (ADMIN): channels, rules and delivery history. */
export function NotificationsSettings({ onOpenReport }: { onOpenReport: (executionId: string) => void }) {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [facets, setFacets] = useState<{ environments: string[]; branches: string[] }>({ environments: [], branches: [] });
  const [editingChannel, setEditingChannel] = useState<Channel | "new" | null>(null);
  const [editingRule, setEditingRule] = useState<Rule | "new" | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<Delivery["status"] | "">("");
  const [openError, setOpenError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [channelList, ruleList, deliveryList] = await Promise.all([
        api<Channel[]>("/api/notifications/channels"),
        api<Rule[]>("/api/notifications/rules"),
        api<Delivery[]>(`/api/notifications/deliveries?limit=50${statusFilter ? `&status=${statusFilter}` : ""}`),
      ]);
      setChannels(channelList);
      setRules(ruleList);
      setDeliveries(deliveryList);
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : "Unable to load notifications." });
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void api<ProjectOption[]>("/api/projects").then((list) => setProjects(list.map((project) => ({ id: project.id, name: project.name })))).catch(() => undefined);
    void api<{ environments: string[]; branches: string[] }>("/api/executions/facets").then(setFacets).catch(() => undefined);
  }, []);

  async function act(key: string, work: () => Promise<string>) {
    setBusy(key);
    setNotice(null);
    try {
      setNotice({ ok: true, text: await work() });
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : "The action failed." });
    } finally {
      setBusy(null);
      await load();
    }
  }

  const done = (message?: string) => {
    setEditingChannel(null);
    setEditingRule(null);
    if (message) setNotice({ ok: true, text: message });
    void load();
  };

  const channelName = (id: string) => channels?.find((channel) => channel.id === id)?.name ?? "deleted channel";

  return (
    <div className="space-y-4">
      {notice && <div className={`flex items-center gap-2 rounded-[12px] px-3 py-2.5 text-[12.5px] ${notice.ok ? "bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]" : "bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]"}`}>{notice.ok ? <CheckCircle2 size={14} /> : <TriangleAlert size={14} />}{notice.text}</div>}

      <Panel icon={<MessageSquare size={17} />} title="Channels" description="Where alerts go. Webhook URLs are stored encrypted and never shown again." actions={editingChannel ? undefined : <Button tone="primary" onClick={() => setEditingChannel("new")}><Plus size={13} />Add channel</Button>}>
        {editingChannel === "new" && <div className="mb-3"><ChannelEditor onDone={done} /></div>}
        {!channels ? <div className="flex items-center gap-2 py-4 text-[13px] text-[var(--text-quaternary)]"><Loader2 size={15} className="animate-spin" />Loading…</div>
          : channels.length === 0 && editingChannel !== "new" ? <p className="text-[12.5px] text-[var(--text-tertiary)]">No channels yet. Add Slack, Microsoft Teams or email.</p>
            : (
              <div className="grid gap-2.5 lg:grid-cols-2">
                {channels.map((channel) => editingChannel !== "new" && editingChannel?.id === channel.id
                  ? <div key={channel.id} className="lg:col-span-2"><ChannelEditor channel={channel} onDone={done} /></div>
                  : (
                    <div key={channel.id} className={`flex items-center gap-3 rounded-[14px] border border-[var(--hairline)] p-3 ${channel.enabled ? "" : "opacity-55"}`}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--fill-tertiary)] text-[var(--text-secondary)]">{CHANNEL_META[channel.type].icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold">{channel.name}</span>
                        <span className="block truncate font-mono text-[11px] text-[var(--text-tertiary)]">{CHANNEL_META[channel.type].label} · {channel.type === "EMAIL" ? channel.recipients?.join(", ") : channel.hint}</span>
                      </span>
                      <Button disabled={busy !== null || !channel.enabled} onClick={() => void act(`test:${channel.id}`, async () => {
                        const response = await fetch(`/api/notifications/channels/${channel.id}/test`, { method: "POST", credentials: "include" });
                        const body = (await response.json()) as Delivery & { message?: string };
                        if (!response.ok) throw new Error(body.error ?? body.message ?? "The test failed.");
                        return `Test sent to ${channel.name}.`;
                      })}>{busy === `test:${channel.id}` ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}Test</Button>
                      <button type="button" title={channel.enabled ? "Disable" : "Enable"} onClick={() => void act(`toggle:${channel.id}`, async () => { await api(`/api/notifications/channels/${channel.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !channel.enabled }) }); return channel.enabled ? `${channel.name} disabled.` : `${channel.name} enabled.`; })} className={`relative h-5 w-9 rounded-full transition ${channel.enabled ? "bg-[var(--status-passed)]" : "bg-[var(--fill-tertiary)]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${channel.enabled ? "left-[18px]" : "left-0.5"}`} /></button>
                      <button type="button" title="Edit" onClick={() => setEditingChannel(channel)} className="text-[var(--text-tertiary)] hover:text-[var(--accent-strong)]"><Pencil size={14} /></button>
                      <button type="button" title="Delete" onClick={() => { if (window.confirm(`Delete the channel “${channel.name}”? Rules stop sending to it.`)) void act(`delete:${channel.id}`, async () => { await api(`/api/notifications/channels/${channel.id}`, { method: "DELETE" }); return "Channel deleted."; }); }} className="text-[var(--text-tertiary)] hover:text-[var(--badge-red-text)]"><Trash2 size={14} /></button>
                    </div>
                  ))}
              </div>
            )}
      </Panel>

      <Panel icon={<Bell size={17} />} title="Rules" description="What to notify, for which projects, environments and branches. The same alert is not repeated within 6 hours." actions={editingRule ? undefined : <Button tone="primary" disabled={!channels || channels.length === 0} onClick={() => setEditingRule("new")}><Plus size={13} />Add rule</Button>}>
        {editingRule === "new" && <div className="mb-3"><RuleEditor channels={channels ?? []} projects={projects} facets={facets} onDone={done} /></div>}
        {rules.length === 0 && editingRule !== "new" ? <p className="text-[12.5px] text-[var(--text-tertiary)]">{channels && channels.length > 0 ? "No rules yet: nothing is sent until you add one." : "Add a channel, then a rule."}</p> : (
          <ul className="space-y-2">
            {rules.map((rule) => editingRule !== "new" && editingRule?.id === rule.id
              ? <li key={rule.id}><RuleEditor rule={rule} channels={channels ?? []} projects={projects} facets={facets} onDone={done} /></li>
              : (
                <li key={rule.id} className={`flex flex-wrap items-center gap-3 rounded-[14px] border border-[var(--hairline)] p-3 ${rule.enabled ? "" : "opacity-55"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13px] font-semibold">{rule.name}{rule.includeAi && <Sparkles size={12} className="text-[var(--accent-strong)]" />}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {rule.events.map((event) => <span key={event} className="rounded-full bg-[var(--fill-tertiary)] px-2 py-px text-[10.5px] font-semibold text-[var(--text-secondary)]">{EVENTS.find((item) => item.id === event)?.label}{event === "PASS_RATE_DROP" && rule.passRateThreshold ? ` < ${Math.round(rule.passRateThreshold * 100)}%` : ""}</span>)}
                    </span>
                    <span className="mt-1 block text-[11.5px] text-[var(--text-tertiary)]">
                      {[
                        rule.filters.projectIds.length ? rule.filters.projectIds.map((id) => projects.find((project) => project.id === id)?.name ?? id).join(", ") : "all projects",
                        rule.filters.environments.length ? `env ${rule.filters.environments.map((value) => (value === NO_VALUE ? "none" : value)).join(", ")}` : null,
                        rule.filters.branches.length ? `branch ${rule.filters.branches.join(", ")}` : null,
                        rule.filters.origins.length === 1 ? (rule.filters.origins[0] === "CI" ? "CI only" : "local only") : null,
                      ].filter(Boolean).join(" · ")} → {rule.channelIds.length ? rule.channelIds.map(channelName).join(", ") : <span className="text-[var(--badge-orange-text)]">no channel</span>}
                    </span>
                  </span>
                  <button type="button" title={rule.enabled ? "Disable" : "Enable"} onClick={() => void act(`rule:${rule.id}`, async () => { await api(`/api/notifications/rules/${rule.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !rule.enabled }) }); return rule.enabled ? "Rule disabled." : "Rule enabled."; })} className={`relative h-5 w-9 rounded-full transition ${rule.enabled ? "bg-[var(--status-passed)]" : "bg-[var(--fill-tertiary)]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${rule.enabled ? "left-[18px]" : "left-0.5"}`} /></button>
                  <button type="button" title="Edit" onClick={() => setEditingRule(rule)} className="text-[var(--text-tertiary)] hover:text-[var(--accent-strong)]"><Pencil size={14} /></button>
                  <button type="button" title="Delete" onClick={() => { if (window.confirm(`Delete the rule “${rule.name}”?`)) void act(`delrule:${rule.id}`, async () => { await api(`/api/notifications/rules/${rule.id}`, { method: "DELETE" }); return "Rule deleted."; }); }} className="text-[var(--text-tertiary)] hover:text-[var(--badge-red-text)]"><Trash2 size={14} /></button>
                </li>
              ))}
          </ul>
        )}
      </Panel>

      <Panel icon={<Send size={17} />} title="Recent deliveries" description="Every alert, AI follow-up and test, with the provider's answer when it failed." actions={
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as Delivery["status"] | "")} className="h-9 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[12.5px]">
          <option value="">All</option><option value="SENT">Sent</option><option value="FAILED">Failed</option><option value="SUPPRESSED">Suppressed</option><option value="SKIPPED">Skipped</option>
        </select>
      }>
        {deliveries.length === 0 ? <p className="text-[12.5px] text-[var(--text-tertiary)]">Nothing sent yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12.5px]">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
                  <th className="pb-2 font-semibold">When</th><th className="pb-2 font-semibold">Status</th><th className="pb-2 font-semibold">Alert</th><th className="pb-2 font-semibold">Channel</th><th className="pb-2 font-semibold">Rule</th><th />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {deliveries.map((delivery) => (
                  <tr key={delivery.id} className="align-top">
                    <td className="py-2 pr-3 text-[var(--text-tertiary)]" title={new Date(delivery.createdAt).toLocaleString()}>{relativeTime(delivery.createdAt)}</td>
                    <td className="py-2 pr-3"><StatusChip tone={STATUS_TONE[delivery.status]}>{delivery.status.toLowerCase()}{delivery.attempts > 1 ? ` · ${delivery.attempts} tries` : ""}</StatusChip></td>
                    <td className="py-2 pr-3">
                      <span className="block font-semibold">{delivery.kind === "AI_FOLLOW_UP" ? "AI follow-up · " : delivery.kind === "TEST" ? "Test · " : ""}{delivery.summary}</span>
                      {delivery.error && (
                        <button type="button" onClick={() => setOpenError(openError === delivery.id ? null : delivery.id)} className={`mt-0.5 block text-left text-[11.5px] ${delivery.status === "FAILED" ? "text-[var(--badge-red-text)]" : "text-[var(--text-tertiary)]"} ${openError === delivery.id ? "" : "max-w-[360px] truncate"}`}>{delivery.error}</button>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">{delivery.channelName ?? "deleted channel"}</td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">{delivery.ruleName ?? "—"}</td>
                    <td className="py-2 text-right">{delivery.executionId && <button type="button" onClick={() => onOpenReport(delivery.executionId as string)} className="text-[11.5px] font-semibold text-[var(--accent-strong)]">Run ↗</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
