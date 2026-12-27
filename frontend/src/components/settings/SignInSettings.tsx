import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, Copy, DoorClosed, DoorOpen, Loader2, TriangleAlert } from "lucide-react";

import { api } from "../../lib/session";
import type { CurrentUser, IdentityProvider } from "../../types/auth";
import { GitHubMark, GoogleMark } from "../auth/brand-icons";
import { Button, StatusChip, type Draft, type SettingView } from "./settings-ui";

interface Guide {
  id: IdentityProvider;
  name: string;
  Mark: typeof GoogleMark;
  idKey: string;
  secretKey: string;
  page: string;
  open: string;
  /** What to do there, besides filling in the fields. */
  notes: string[];
  after: string;
  /** The fields to fill in, with the names that the provider gives them. */
  fields: (addresses: { home: string; callback: string }) => [label: string, value: string][];
  looksLikeId: RegExp;
  idHint: string;
}

const GUIDES: Guide[] = [
  {
    id: "github", name: "GitHub", Mark: GitHubMark, idKey: "GITHUB_CLIENT_ID", secretKey: "GITHUB_CLIENT_SECRET",
    page: "https://github.com/settings/applications/new", open: "Open GitHub",
    notes: ["Leave “Allow wildcard matching” and “Enable Device Flow” unchecked."],
    after: "Press Register application, and then Generate a new client secret. GitHub shows it only once.",
    fields: ({ home, callback }) => [["Application name", "Qualnexa"], ["Homepage URL", home], ["Redirect URI", callback]],
    looksLikeId: /^[A-Za-z0-9.]{16,40}$/, idHint: "about 20 letters and numbers",
  },
  {
    id: "google", name: "Google", Mark: GoogleMark, idKey: "GOOGLE_CLIENT_ID", secretKey: "GOOGLE_CLIENT_SECRET",
    page: "https://console.cloud.google.com/apis/credentials", open: "Open Google Cloud",
    notes: ["Create or choose a project. In its consent screen choose External, and publish the app: while it is in testing, only the people that you list can enter.", "Then create an OAuth client ID of type Web application."],
    after: "Press Create. Google shows the client ID and the secret.",
    fields: ({ home, callback }) => [["Name", "Qualnexa"], ["Authorized JavaScript origins", home], ["Authorized redirect URIs", callback]],
    looksLikeId: /\.apps\.googleusercontent\.com$/, idHint: "it ends in .apps.googleusercontent.com",
  },
];

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button type="button" onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true)).catch(() => undefined)}
      aria-label={`Copy ${label}`} className="flex w-full items-center gap-4 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--fill-quaternary)]">
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] leading-4 text-[var(--text-tertiary)]">{label}</span>
        <code className="block break-all font-mono text-[12.5px] leading-5 text-[var(--text-primary)]">{value}</code>
      </span>
      <span className={`inline-flex w-[68px] shrink-0 items-center justify-end gap-1.5 text-[12px] font-medium transition-colors ${copied ? "text-[var(--badge-green-text)]" : "text-[var(--accent-strong)]"}`}>
        {copied ? <Check size={13} className="animate-pop-in" /> : <Copy size={13} />}{copied ? "Copied" : "Copy"}
      </span>
    </button>
  );
}

function Step({ number, title, done, open, last = false, onOpen, children }: { number: number; title: string; done: boolean; open: boolean; last?: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <li className="relative pl-11">
      {!last && (
        <span aria-hidden className="absolute bottom-0 left-[13px] top-8 w-px bg-[var(--hairline-strong)]">
          <span className={`block h-full w-full origin-top bg-[var(--accent-fill)] transition-transform duration-500 ${done ? "scale-y-100" : "scale-y-0"}`} />
        </span>
      )}
      <span aria-hidden className={`absolute left-0 top-1 flex h-[27px] w-[27px] items-center justify-center rounded-full border text-[12px] font-semibold tabular-nums transition-colors duration-300 ${done ? "border-transparent bg-[var(--accent-fill)] text-white" : open ? "border-[var(--accent-fill)] text-[var(--accent-strong)]" : "border-[var(--hairline-strong)] text-[var(--text-tertiary)]"}`}>
        {done ? <Check size={14} className="animate-pop-in" /> : number}
      </span>
      <button type="button" aria-expanded={open} onClick={onOpen} className={`block w-full py-1.5 text-left text-[13.5px] font-semibold leading-6 transition-colors ${open || done ? "" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>{title}</button>
      <div className="qn-collapse" data-open={open} inert={!open}>
        <div><div className="space-y-3 pb-6 pt-1.5 text-[12.5px] leading-5 text-[var(--text-secondary)]">{children}</div></div>
      </div>
      {!open && <div className="h-3" />}
    </li>
  );
}

interface Props {
  settings: Map<string, SettingView>;
  draft: Draft;
  saving: boolean;
  home: string;
  callbacks: Record<IdentityProvider, string>;
  control: (key: string, label?: string) => ReactNode;
  onSave: (keys: string[]) => Promise<void>;
  onDiscard: (keys: string[]) => void;
  /** Undefined: as it is saved. */
  onToggleSignup: (open: boolean | undefined) => void;
}

function ProviderGuide({ guide, settings, draft, saving, home, callbacks, control, onSave, onDiscard, user }: Props & { guide: Guide; user: CurrentUser | null }) {
  const { name, idKey, secretKey } = guide;
  const keys = [idKey, secretKey];
  const ready = keys.every((key) => settings.get(key)?.set);
  const connected = user?.providers.includes(guide.id) ?? false;
  const [chosen, setChosen] = useState<number | null>(null);
  const [created, setCreated] = useState(false);
  const [testing, setTesting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const open = chosen ?? (ready ? 3 : created ? 2 : 1);
  const toggle = (step: number) => setChosen(open === step ? 0 : step);
  const dirty = keys.some((key) => key in draft);
  const typed = draft[idKey];
  const strange = typeof typed === "string" && typed.trim() !== "" && !guide.looksLikeId.test(typed.trim());
  // Both are needed: saving one alone would leave it off without saying why.
  const complete = keys.every((key) => (key in draft ? typeof draft[key] === "string" : settings.get(key)?.set)) || keys.every((key) => draft[key] === null);

  async function connect() {
    setTesting(true);
    setProblem(null);
    try {
      const { url } = await api<{ url: string }>(`/api/auth/me/providers/${guide.id}`, { method: "POST" });
      window.location.assign(url);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : `${name} could not be opened.`);
      setTesting(false);
    }
  }

  return (
    <ol>
      <Step number={1} title={`Create the app in ${name}`} done={ready || created} open={open === 1} onOpen={() => toggle(1)}>
        {guide.notes.length > 1 && guide.notes.map((note) => <p key={note}>{note}</p>)}
        <p>Fill in its form with this. Press a line to copy it.</p>
        <div className="divide-y divide-[var(--hairline)] overflow-hidden rounded-control border border-[var(--hairline-strong)] bg-[var(--fill-quinary)]">
          {guide.fields({ home, callback: callbacks[guide.id] }).map(([label, value]) => <CopyRow key={label} label={label} value={value} />)}
        </div>
        {guide.notes.length === 1 && <p>{guide.notes[0]}</p>}
        <p>{guide.after}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a href={guide.page} target="_blank" rel="noreferrer" className="qn-btn qn-btn-primary">{guide.open}<ArrowUpRight size={14} /></a>
          <Button onClick={() => { setCreated(true); setChosen(2); }}>I have the ID and the secret</Button>
        </div>
      </Step>

      <Step number={2} title="Paste the ID and the secret" done={ready} open={open === 2} onOpen={() => toggle(2)}>
        <div className="grid gap-4 sm:grid-cols-2">
          {control(idKey, "Client ID")}
          {control(secretKey, "Client secret")}
        </div>
        {strange && <p className="flex items-start gap-1.5 text-[var(--badge-orange-text)]"><TriangleAlert size={14} className="mt-0.5 shrink-0" />This does not look like a client ID of {name}: {guide.idHint}.</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button tone="primary" disabled={!dirty || !complete || saving} onClick={() => void onSave(keys).then(() => setChosen(null))}>{saving && <Loader2 size={13} className="animate-spin" />}Save</Button>
          {dirty && <Button onClick={() => onDiscard(keys)}>Discard</Button>}
        </div>
      </Step>

      <Step number={3} title="Check it with your account" done={connected} open={open === 3} last onOpen={() => toggle(3)}>
        <p>{connected ? `It works: you can sign in with ${name}.` : ready ? `${name} asks for your permission and brings you back to your profile. From then on you can also sign in with it.` : "First save the ID and the secret."}</p>
        {ready && !connected && <Button tone="primary" disabled={testing || !user} onClick={() => void connect()}>{testing ? <Loader2 size={13} className="animate-spin" /> : <guide.Mark size={14} />}Connect my {name}</Button>}
        {problem && <p role="alert" className="text-[var(--badge-red-text)]">{problem}</p>}
      </Step>
    </ol>
  );
}

/** Settings → Sign-in and access: one provider at a time, step by step, and who can join. */
export function SignInSettings(props: Props) {
  const { settings, draft, control, onSave, onDiscard, saving } = props;
  const [selected, setSelected] = useState<IdentityProvider>("github");
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    void api<{ user: CurrentUser }>("/api/auth/me").then((answer) => setUser(answer.user)).catch(() => undefined);
  }, []);

  const isOn = (guide: Guide) => Boolean(settings.get(guide.idKey)?.set && settings.get(guide.secretKey)?.set);
  const guide = GUIDES.find((item) => item.id === selected) ?? GUIDES[0]!;
  const anyOn = GUIDES.some(isOn);

  const signup = settings.get("QUALNEXA_OPEN_SIGNUP");
  const openNow = signup?.value === "true";
  const accessKeys = ["QUALNEXA_ALLOWED_DOMAINS", "QUALNEXA_SESSION_DAYS", "QUALNEXA_OPEN_SIGNUP"];
  const wanted = "QUALNEXA_OPEN_SIGNUP" in draft ? draft.QUALNEXA_OPEN_SIGNUP === true : openNow;
  const accessDirty = accessKeys.some((key) => key in draft);

  return (
    <div className="qn-stagger space-y-4">
      <section className="panel overflow-hidden rounded-panel">
        <header className="px-5 pb-4 pt-5">
          <h2 className="text-[15px] font-semibold tracking-tight">Sign-in methods</h2>
          <p className="mt-0.5 text-[12.5px] leading-5 text-[var(--text-tertiary)]">People enter with an account they already have. Who has a password keeps using it.</p>
        </header>

        <div role="tablist" aria-label="Provider" className="relative grid grid-cols-2 border-y border-[var(--hairline)]">
          {GUIDES.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={item.id === selected} onClick={() => setSelected(item.id)}
              className={`flex items-center gap-3 px-5 py-3.5 text-left transition-colors ${item.id === selected ? "bg-[var(--accent-soft-surface)]" : "hover:bg-[var(--fill-quinary)]"}`}>
              <item.Mark size={20} />
              <span className="min-w-0 flex-1 text-[13.5px] font-semibold">{item.name}</span>
              <StatusChip tone={isOn(item) ? "ok" : "off"}>{isOn(item) ? "On" : "Off"}</StatusChip>
            </button>
          ))}
          <span aria-hidden className="absolute bottom-[-1px] left-0 h-[2px] w-1/2 bg-[var(--accent-fill)] transition-transform duration-300" style={{ transform: `translateX(${GUIDES.indexOf(guide) * 100}%)`, transitionTimingFunction: "var(--ease)" }} />
        </div>

        <div key={guide.id} role="tabpanel" aria-label={guide.name} className="qn-slide-in px-5 pb-3 pt-5">
          <ProviderGuide {...props} guide={guide} user={user} />
        </div>
      </section>

      <section className="panel rounded-panel p-5">
        <h2 className="text-[15px] font-semibold tracking-tight">Who can join</h2>
        <p className="mt-0.5 text-[12.5px] leading-5 text-[var(--text-tertiary)]">Each person gets their own space and never sees your projects.</p>

        <div className={`mt-4 flex items-center gap-4 rounded-control border px-4 py-3.5 transition-colors duration-300 ${wanted ? "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)]" : "border-[var(--hairline-strong)]"}`}>
          <span key={String(wanted)} className="animate-pop-in shrink-0 text-[var(--accent-strong)]">{wanted ? <DoorOpen size={22} strokeWidth={1.7} /> : <DoorClosed size={22} strokeWidth={1.7} />}</span>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold">{wanted ? "Anyone can create an account" : "Only invited people"}{"QUALNEXA_OPEN_SIGNUP" in draft && <span className="ml-2 text-[11.5px] text-[var(--accent-strong)]">Not saved yet</span>}</div>
            <p className="text-[12px] leading-5 text-[var(--text-tertiary)]">{wanted && !anyOn ? "Set up GitHub or Google first: without them, each new person waits for an activation email." : wanted ? "They enter with the providers that are on, within the limits of Settings → Limits." : "And who has an email of the domains below."}</p>
          </div>
          <button type="button" role="switch" aria-label="Open sign-up" aria-checked={wanted} disabled={signup?.locked}
            title={signup?.locked ? "Set by an environment variable of the server" : undefined}
            onClick={() => props.onToggleSignup(!wanted === openNow ? undefined : !wanted)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 ${wanted ? "bg-[var(--accent-fill)]" : "bg-[var(--hairline-heavy)]"}`}>
            <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${wanted ? "translate-x-5" : ""}`} />
          </button>
        </div>

        <div className="mt-5 grid items-start gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {control("QUALNEXA_ALLOWED_DOMAINS")}
          {control("QUALNEXA_SESSION_DAYS")}
        </div>
        <div className="qn-collapse" data-open={accessDirty} inert={!accessDirty}>
          <div><div className="flex gap-2 pt-4">
            <Button tone="primary" disabled={saving} onClick={() => void onSave(accessKeys)}>{saving && <Loader2 size={13} className="animate-spin" />}Save</Button>
            <Button onClick={() => onDiscard(accessKeys)}>Discard</Button>
          </div></div>
        </div>
      </section>
    </div>
  );
}
