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
  CurrentUser,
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

/** Settings → Profile: own name, password, sign-in methods and sessions. */
export function ProfileSettings({ user, onUserChange, onSignOut }: { user: CurrentUser; onUserChange: (user: CurrentUser) => void; onSignOut: () => void }) {
  const [name, setName] = useState(user.name);
  const [sessions, setSessions] = useState<number | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ area: string; ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void api<{ sessions: number }>("/api/auth/me").then((me) => setSessions(me.sessions)).catch(() => setSessions(null));
  }, []);

  async function run(area: string, work: () => Promise<string>) {
    setBusy(area);
    setMessage(null);
    try {
      setMessage({ area, ok: true, text: await work() });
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

      <Panel icon={<KeyRound size={17} />} title="Sign-in methods" description={user.hasPassword ? "Change your password. Your other sessions are signed out." : "You sign in with a provider. Set a password to also sign in with email."}>
        <div className="mb-4 flex flex-wrap gap-2">
          <span className={`inline-flex items-center gap-2 rounded-control border px-3 py-1.5 text-[12px] font-medium ${user.hasPassword ? "border-[var(--hairline-strong)]" : "border-dashed border-[var(--hairline-strong)] text-[var(--text-quaternary)]"}`}><KeyRound size={13} />Password{user.hasPassword ? "" : " · not set"}</span>
          {user.providers.includes("google") && <span className="inline-flex items-center gap-2 rounded-control border border-[var(--hairline-strong)] px-3 py-1.5 text-[12px] font-medium"><GoogleMark size={13} />Google</span>}
          {user.providers.includes("github") && <span className="inline-flex items-center gap-2 rounded-control border border-[var(--hairline-strong)] px-3 py-1.5 text-[12px] font-medium"><GitHubMark size={13} />GitHub</span>}
        </div>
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
