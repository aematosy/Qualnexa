import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  MonitorSmartphone,
  Save,
  User,
} from "lucide-react";

import type {
  AuthProviders,
  CurrentUser,
  IdentityProvider,
} from "../../types/auth";

import {
  api,
} from "../../lib/session";

import {
  GitHubMark,
  GoogleMark,
} from "../auth/brand-icons";

import {
  Button,
  Panel,
  StatusChip,
  relativeTime,
} from "./settings-ui";

const input = "h-9 w-full rounded-control border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[12.5px] outline-none focus:border-[var(--accent-strong)] disabled:bg-[var(--fill-quinary)] disabled:text-[var(--text-tertiary)]";

function Message({ ok, text }: { ok: boolean; text: string }) {
  return <div className={`mt-3 rounded-control px-3 py-2 text-[12px] ${ok ? "bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]" : "bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]"}`}>{text}</div>;
}

const PROVIDERS = [
  { id: "google", name: "Google", Mark: GoogleMark },
  { id: "github", name: "GitHub", Mark: GitHubMark },
] as const;

const CONNECT_ERRORS: Record<string, string> = {
  oauth_taken: "That account already belongs to another person in Qualnexa.",
  oauth_other: "Another account of that provider is connected. Disconnect it first.",
  oauth_cancelled: "It was not connected: you cancelled it.",
  oauth_state: "The connection expired or was interrupted. Try again.",
};

/** Settings → Profile: own name, password, sign-in methods and sessions. */
export function ProfileSettings({ user, onUserChange, onSignOut }: { user: CurrentUser; onUserChange: (user: CurrentUser) => void; onSignOut: () => void }) {
  const [name, setName] = useState(user.name);
  const [sessions, setSessions] = useState<number | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // Back from a provider that could not be connected.
  const [message, setMessage] = useState<{ area: string; ok: boolean; text: string } | null>(() => {
    const code = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("error");
    return code ? { area: "providers", ok: false, text: CONNECT_ERRORS[code] ?? "The provider could not be connected. Try again." } : null;
  });
  const [available, setAvailable] = useState<AuthProviders | null>(null);

  useEffect(() => {
    void api<{ sessions: number }>("/api/auth/me").then((me) => setSessions(me.sessions)).catch(() => setSessions(null));
    void api<AuthProviders>("/api/auth/providers").then(setAvailable).catch(() => undefined);
    // Said once: a reload does not repeat it.
    if (window.location.hash.includes("?error=")) window.history.replaceState(null, "", window.location.hash.split("?")[0]);
  }, []);

  const shown = PROVIDERS.filter(({ id }) => user.providers.includes(id) || available?.[id]);
  const onlyMethod = !user.hasPassword && user.providers.length === 1;

  function connect(id: IdentityProvider) {
    void run(id, async () => {
      const { url } = await api<{ url: string }>(`/api/auth/me/providers/${id}`, { method: "POST" });
      window.location.assign(url);
      return "";
    }, "providers");
  }

  function disconnect(id: IdentityProvider, label: string) {
    void run(id, async () => {
      const { user: updated } = await api<{ user: CurrentUser }>(`/api/auth/me/providers/${id}`, { method: "DELETE" });
      onUserChange(updated);
      return `${label} disconnected.`;
    }, "providers");
  }

  async function run(work: string, action: () => Promise<string>, area = work) {
    setBusy(work);
    setMessage(null);
    try {
      const text = await action();
      setMessage(text ? { area, ok: true, text } : null);
    } catch (cause) {
      setMessage({ area, ok: false, text: cause instanceof Error ? cause.message : "Something went wrong." });
    } finally {
      setBusy(null);
    }
  }

  function saveName(event: FormEvent) {
    event.preventDefault();
    void run("name", async () => {
      const { user: updated } = await api<{ user: CurrentUser }>("/api/auth/me", { method: "PATCH", body: JSON.stringify({ name }) });
      onUserChange(updated);
      return "Name updated.";
    });
  }

  function changePassword(event: FormEvent) {
    event.preventDefault();
    if (next !== confirm) {
      setMessage({ area: "password", ok: false, text: "The new passwords do not match." });
      return;
    }
    void run("password", async () => {
      const result = await api<{ closedSessions: number }>("/api/auth/me/password", { method: "POST", body: JSON.stringify({ current, password: next }) });
      setCurrent(""); setNext(""); setConfirm("");
      setSessions(1);
      onUserChange({ ...user, hasPassword: true });
      return `Password ${user.hasPassword ? "changed" : "set"}.${result.closedSessions > 0 ? ` ${result.closedSessions} other session(s) signed out.` : ""}`;
    });
  }

  return (
    <div className="space-y-4">
      <Panel icon={<User size={17} />} title="Your account" description={`Member since ${new Date(user.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · last sign-in ${relativeTime(user.lastLoginAt)}`}>
        <form onSubmit={saveName} className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-semibold text-[var(--text-secondary)]">Name</span>
            <input className={input} value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-semibold text-[var(--text-secondary)]">Email</span>
            <input className={input} value={user.email} disabled />
          </label>
          <div className="flex flex-wrap items-center gap-2 md:col-span-2">
            <StatusChip tone={user.role === "ADMIN" ? "info" : "off"}>{user.role === "ADMIN" ? "Administrator" : "Member"}</StatusChip>
            <StatusChip tone="ok">Email verified</StatusChip>
            <span className="ml-auto"><Button type="submit" tone="primary" disabled={busy === "name" || !name.trim() || name.trim() === user.name}>{busy === "name" ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}Save name</Button></span>
          </div>
        </form>
        {message?.area === "name" && <Message ok={message.ok} text={message.text} />}
      </Panel>

      <Panel icon={<KeyRound size={17} />} title="Sign-in methods" description={user.hasPassword ? "Every way to enter this account. Changing the password signs out your other sessions." : "Every way to enter this account. With a password you can also sign in with your email."}>
        {shown.length > 0 && (
          <div className="mb-5 divide-y divide-[var(--hairline)] rounded-control border border-[var(--hairline)]">
            {shown.map(({ id, name: label, Mark }) => {
              const connected = user.providers.includes(id);
              return (
                <div key={id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <Mark size={16} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{label}</div>
                    <div className="text-[11.5px] text-[var(--text-tertiary)]">{connected ? `You can sign in with ${label}` : "Not connected"}</div>
                  </div>
                  {connected
                    ? <Button disabled={busy === id || onlyMethod} title={onlyMethod ? "It is your only way to sign in" : undefined} onClick={() => disconnect(id, label)}>{busy === id && <Loader2 size={13} className="animate-spin" />}Disconnect</Button>
                    : <Button disabled={busy === id} onClick={() => connect(id)}>{busy === id && <Loader2 size={13} className="animate-spin" />}Connect</Button>}
                </div>
              );
            })}
          </div>
        )}
        {message?.area === "providers" && <div className="-mt-2 mb-5"><Message ok={message.ok} text={message.text} /></div>}
        <div className="mb-2 text-[12.5px] font-semibold">{user.hasPassword ? "Change your password" : "Set a password"}</div>
        <form onSubmit={changePassword} className="grid gap-3 md:grid-cols-3">
          {user.hasPassword && <input className={input} type="password" autoComplete="current-password" placeholder="Current password" value={current} onChange={(event) => setCurrent(event.target.value)} required />}
          <input className={input} type="password" autoComplete="new-password" placeholder="New password (10+ characters)" minLength={10} value={next} onChange={(event) => setNext(event.target.value)} required />
          <input className={input} type="password" autoComplete="new-password" placeholder="Repeat the new password" value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
          <div className="md:col-span-3 flex justify-end"><Button type="submit" tone="primary" disabled={busy === "password"}>{busy === "password" ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}{user.hasPassword ? "Change password" : "Set password"}</Button></div>
        </form>
        {message?.area === "password" && <Message ok={message.ok} text={message.text} />}
      </Panel>

      <Panel
        icon={<MonitorSmartphone size={17} />}
        title="Sessions"
        description={sessions === null ? "Browsers where you are signed in." : `You are signed in on ${sessions} browser${sessions === 1 ? "" : "s"}.`}
        actions={
          <>
            <Button disabled={busy === "sessions" || (sessions ?? 0) <= 1} onClick={() => void run("sessions", async () => { const result = await api<{ closedSessions: number }>("/api/auth/me/sessions/revoke-others", { method: "POST" }); setSessions(1); return `${result.closedSessions} other session(s) signed out.`; })}>Sign out other sessions</Button>
            <Button tone="danger" onClick={onSignOut}><LogOut size={13} />Sign out</Button>
          </>
        }
      >
        {message?.area === "sessions" ? <Message ok={message.ok} text={message.text} /> : <p className="text-[12px] text-[var(--text-tertiary)]">Sessions last {""}up to the period set by your administrator and are renewed while you use Qualnexa.</p>}
      </Panel>
    </div>
  );
}
