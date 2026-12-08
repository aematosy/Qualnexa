import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";

import type {
  CurrentUser,
  Role,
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

interface Member extends CurrentUser {
  sessions: number;
}

interface Invitation {
  id: string;
  email: string;
  role: Role;
  invitedBy?: string;
  createdAt: string;
  expiresAt: string;
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

/** Settings → Team (ADMIN): members, roles, access and invitations. */
export function TeamSettings({ currentUser }: { currentUser: CurrentUser }) {
  const [users, setUsers] = useState<Member[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("MEMBER");

  const load = useCallback(async () => {
    try {
      const team = await api<{ users: Member[]; invitations: Invitation[] }>("/api/team");
      setUsers(team.users);
      setInvitations(team.invitations);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the team.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(key: string, work: () => Promise<string | void>) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const message = await work();
      if (message) setNotice(message);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The action failed.");
    } finally {
      setBusy(null);
    }
  }

  function invite(event: FormEvent) {
    event.preventDefault();
    void act("invite", async () => {
      const result = await api<{ delivery: string }>("/api/team/invitations", { method: "POST", body: JSON.stringify({ email, role }) });
      const sentTo = email;
      setEmail("");
      return result.delivery === "dev" ? `Invitation for ${sentTo} saved in the dev mailbox.` : `Invitation sent to ${sentTo}.`;
    });
  }

  const admins = users?.filter((user) => user.role === "ADMIN" && user.status === "ACTIVE").length ?? 0;

  return (
    <div className="space-y-4">
      {error && <div className="rounded-[12px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-3 py-2.5 text-[12.5px] text-[var(--badge-red-text)]">{error}</div>}
      {notice && <div className="rounded-[12px] border border-[var(--status-passed)]/25 bg-[var(--success-soft-surface)] px-3 py-2.5 text-[12.5px] text-[var(--badge-green-text)]">{notice}</div>}

      <Panel icon={<UserPlus size={17} />} title="Invite people" description="They receive an email with a link valid for 7 days, and can join with a password, Google or GitHub using that email.">
        <form onSubmit={invite} className="flex flex-wrap gap-2">
          <span className="relative min-w-[240px] flex-1">
            <Mail size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-quaternary)]" />
            <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@company.com" className="h-9 w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] pl-8 pr-3 text-[12.5px] outline-none focus:border-[var(--accent-strong)]" />
          </span>
          <select value={role} onChange={(event) => setRole(event.target.value as Role)} className="h-9 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[12.5px]">
            <option value="MEMBER">Member</option>
            <option value="ADMIN">Administrator</option>
          </select>
          <Button type="submit" tone="primary" disabled={busy === "invite" || !email}>{busy === "invite" ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}Send invitation</Button>
        </form>

        {invitations.length > 0 && (
          <div className="mt-4 divide-y divide-[var(--hairline)] rounded-[12px] border border-[var(--hairline)]">
            {invitations.map((invitation) => (
              <div key={invitation.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-[12.5px]">
                <Mail size={14} className="text-[var(--text-quaternary)]" />
                <span className="font-medium">{invitation.email}</span>
                <StatusChip tone={invitation.role === "ADMIN" ? "info" : "off"}>{invitation.role === "ADMIN" ? "Administrator" : "Member"}</StatusChip>
                <span className="text-[11.5px] text-[var(--text-quaternary)]">invited {relativeTime(invitation.createdAt)}{invitation.invitedBy ? ` by ${invitation.invitedBy}` : ""} · expires {relativeTime(invitation.expiresAt)}</span>
                <span className="ml-auto flex gap-1.5">
                  <Button disabled={busy !== null} onClick={() => void act(`resend:${invitation.id}`, async () => { await api(`/api/team/invitations/${invitation.id}/resend`, { method: "POST" }); return `Invitation sent again to ${invitation.email}.`; })}><RefreshCw size={12} />Resend</Button>
                  <Button tone="danger" disabled={busy !== null} onClick={() => void act(`cancel:${invitation.id}`, async () => { await api(`/api/team/invitations/${invitation.id}`, { method: "DELETE" }); return "Invitation cancelled."; })}><Trash2 size={12} />Cancel</Button>
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel icon={<Users size={17} />} title={`Members${users ? ` · ${users.length}` : ""}`} description="Administrators manage the team, the settings and the CI tokens. Members use everything else. At least one active administrator always remains.">
        {!users ? (
          <div className="flex items-center gap-2 py-6 text-[13px] text-[var(--text-quaternary)]"><Loader2 size={15} className="animate-spin" />Loading…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12.5px]">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
                  <th className="pb-2 font-semibold">Member</th>
                  <th className="pb-2 font-semibold">Sign-in</th>
                  <th className="pb-2 font-semibold">Last sign-in</th>
                  <th className="pb-2 font-semibold">Role</th>
                  <th className="pb-2 text-right font-semibold">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {users.map((user) => {
                  const self = user.id === currentUser.id;
                  const lastAdmin = user.role === "ADMIN" && user.status === "ACTIVE" && admins <= 1;
                  return (
                    <tr key={user.id} className={user.status === "DISABLED" ? "opacity-55" : ""}>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#0a84ff] to-[#5e5ce6] text-[11px] font-semibold text-white">{initials(user.name)}</span>
                          <span>
                            <span className="block font-semibold">{user.name}{self && <span className="ml-1.5 text-[11px] font-medium text-[var(--text-quaternary)]">(you)</span>}</span>
                            <span className="block text-[11.5px] text-[var(--text-tertiary)]">{user.email}</span>
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5">
                        <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                          {user.hasPassword && <span title="Password" className="rounded-full bg-[var(--fill-tertiary)] px-2 py-px text-[10.5px] font-semibold">Password</span>}
                          {user.providers.includes("google") && <span title="Google"><GoogleMark size={14} /></span>}
                          {user.providers.includes("github") && <span title="GitHub"><GitHubMark size={14} /></span>}
                          {!user.verified && <StatusChip tone="warn">Pending activation</StatusChip>}
                        </span>
                      </td>
                      <td className="py-2.5 text-[var(--text-tertiary)]">{relativeTime(user.lastLoginAt)}{user.sessions > 0 ? ` · ${user.sessions} session${user.sessions === 1 ? "" : "s"}` : ""}</td>
                      <td className="py-2.5">
                        <select
                          value={user.role}
                          disabled={busy !== null || lastAdmin}
                          title={lastAdmin ? "The last administrator cannot be demoted." : undefined}
                          onChange={(event) => void act(`role:${user.id}`, async () => { await api(`/api/team/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ role: event.target.value }) }); })}
                          className="h-8 rounded-[9px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-2 text-[12px] disabled:opacity-60"
                        >
                          <option value="ADMIN">Administrator</option>
                          <option value="MEMBER">Member</option>
                        </select>
                      </td>
                      <td className="py-2.5 text-right">
                        {self ? <StatusChip tone="ok"><ShieldCheck size={11} />Active</StatusChip> : user.status === "ACTIVE" ? (
                          <Button tone="danger" disabled={busy !== null || lastAdmin} onClick={() => void act(`status:${user.id}`, async () => { await api(`/api/team/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ status: "DISABLED" }) }); return `${user.name} was disabled and signed out.`; })}>Disable</Button>
                        ) : (
                          <Button disabled={busy !== null} onClick={() => void act(`status:${user.id}`, async () => { await api(`/api/team/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ status: "ACTIVE" }) }); return `${user.name} can sign in again.`; })}>Enable</Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
