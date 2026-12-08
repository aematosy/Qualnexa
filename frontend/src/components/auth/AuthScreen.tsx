import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Inbox,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  Mail,
  ShieldCheck,
  TriangleAlert,
  User,
  UserPlus,
  Webhook,
} from "lucide-react";

import type {
  AuthProviders,
  CurrentUser,
} from "../../types/auth";

import {
  api,
} from "../../lib/session";

import {
  type AuthMode,
  type AuthPage,
} from "../../lib/public-route";

import {
  GitHubMark,
  GoogleMark,
} from "./brand-icons";

type Mode = AuthMode | "forgot";
const ERRORS: Record<string, string> = {
  oauth_state: "The sign-in expired or was interrupted. Please try again.",
  oauth_cancelled: "Sign-in was cancelled.",
  oauth_email: "Your account at the provider has no verified email address.",
  oauth_failed: "The provider could not complete the sign-in. Try again in a moment.",
  oauth_unavailable: "This sign-in method is not configured.",
  not_invited: "You need an invitation to join this workspace. Ask an administrator.",
  disabled: "This account is disabled. Ask an administrator.",
};

function Field({ label, icon, ...props }: { label: string; icon: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11.5px] font-semibold text-[var(--text-secondary)]">{label}</span>
      <span className="flex items-center gap-2 rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 transition focus-within:border-[var(--accent-strong)] focus-within:shadow-[0_0_0_3px_var(--accent-soft-surface)]">
        <span className="text-[var(--text-quaternary)]">{icon}</span>
        <input {...props} className="h-10 w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--text-quinary)]" />
      </span>
    </label>
  );
}

function PasswordMeter({ value }: { value: string }) {
  const checks = [value.length >= 10, /[A-Z]/.test(value) && /[a-z]/.test(value), /\d/.test(value), /[^A-Za-z0-9]/.test(value)];
  const score = checks.filter(Boolean).length;
  const color = value.length < 10 ? "var(--status-failed)" : score >= 3 ? "var(--status-passed)" : "var(--status-error)";
  return (
    <div className="mt-1.5 flex items-center gap-2 text-[10.5px] text-[var(--text-quaternary)]">
      <span className="flex flex-1 gap-1">
        {[0, 1, 2, 3].map((index) => <span key={index} className="h-1 flex-1 rounded-full" style={{ background: index < score ? color : "var(--fill-tertiary)" }} />)}
      </span>
      {value.length < 10 ? `${10 - value.length} more characters` : score >= 3 ? "Strong" : "Add numbers or symbols"}
    </div>
  );
}

function Notice({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  const style = tone === "error"
    ? "border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]"
    : tone === "success"
      ? "border-[var(--status-passed)]/25 bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]"
      : "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] text-[var(--text-secondary)]";
  const Icon = tone === "error" ? TriangleAlert : tone === "success" ? CheckCircle2 : Inbox;
  return <div className={`flex items-start gap-2 rounded-[12px] border px-3 py-2.5 text-[12.5px] leading-5 ${style}`}><Icon size={14} className="mt-0.5 shrink-0" /><span>{children}</span></div>;
}

function Brand() {
  const points = [
    { icon: <Layers size={16} />, title: "Every framework, one place", text: "Playwright, Karate, Serenity, Pytest, Cypress or any command, run and tracked the same way." },
    { icon: <Webhook size={16} />, title: "Your pipelines included", text: "GitHub Actions, GitLab CI and Jenkins publish their results next to local runs." },
    { icon: <Bot size={16} />, title: "AI that reads the failures", text: "Triage, flaky test analysis and quality briefings on your real history." },
  ];
  return (
    <aside className="relative hidden overflow-hidden bg-gradient-to-br from-[#0a2540] via-[#0b3d91] to-[#5e5ce6] p-12 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 left-10 h-96 w-96 rounded-full bg-[#5ac8fa]/20 blur-3xl" />
      <div className="relative flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
        <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-white/15 backdrop-blur"><ShieldCheck size={19} /></span>
        Qualnexa
      </div>
      <div className="relative max-w-md">
        <h1 className="text-[34px] font-semibold leading-tight tracking-tight">Quality engineering, observed end to end.</h1>
        <div className="mt-8 space-y-5">
          {points.map((point) => (
            <div key={point.title} className="flex gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white/12">{point.icon}</span>
              <div>
                <div className="text-[14px] font-semibold">{point.title}</div>
                <div className="mt-0.5 text-[12.5px] leading-5 text-white/70">{point.text}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="relative text-[11.5px] text-white/50">Self-hosted · your data stays in your infrastructure</div>
    </aside>
  );
}

/**
 * Full-screen sign-in: email + password, Google, GitHub, sign-up, password
 * reset, and the pages opened from emails (activate, invitation, reset).
 */
export function AuthScreen({ page, onSignedIn }: { page: AuthPage; onSignedIn: (user: CurrentUser) => void }) {
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [mode, setModeState] = useState<Mode>(page.kind === "form" && page.mode ? page.mode : "signin");

  // Sign-in and sign-up each have their own address, so a reload or a shared link keeps the mode.
  function setMode(next: Mode) {
    setModeState(next);
    if (next !== "forgot" && page.kind === "form") {
      const target = next === "signup" ? "#/signup" : "#/login";
      if (window.location.hash !== target) {
        window.history.replaceState(null, "", target);
        // replaceState fires no event: tell the gate, which keeps the form mounted.
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
    }
  }

  // A link to #/login or #/signup while the form is open switches the mode.
  const routeMode = page.kind === "form" ? page.mode : undefined;
  useEffect(() => {
    if (routeMode) setModeState(routeMode);
  }, [routeMode]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(page.kind === "form" && page.error ? ERRORS[page.error] ?? "Sign-in failed." : null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [invitation, setInvitation] = useState<{ email: string; role: string; invitedBy?: string } | null>(null);

  useEffect(() => {
    void api<AuthProviders>("/api/auth/providers").then(setProviders).catch(() => setProviders(null));
  }, []);

  useEffect(() => {
    if (providers?.firstAccount) setModeState("signup");
  }, [providers?.firstAccount]);

  // Pages opened from an email.
  useEffect(() => {
    if (page.kind === "verify") {
      setBusy(true);
      void api<{ user: CurrentUser }>("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ token: page.token }) })
        .then(({ user }) => onSignedIn(user))
        .catch((cause: Error) => setError(cause.message))
        .finally(() => setBusy(false));
    }
    if (page.kind === "invite") {
      void api<{ email: string; role: string; invitedBy?: string }>(`/api/auth/invitations/${encodeURIComponent(page.token)}`)
        .then(setInvitation)
        .catch((cause: Error) => setError(cause.message));
    }
  }, [page, onSignedIn]);

  const devMailbox = providers?.mail === "dev";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setUnverified(false);
    setBusy(true);

    try {
      if (page.kind === "invite") {
        const { user } = await api<{ user: CurrentUser }>(`/api/auth/invitations/${encodeURIComponent(page.token)}/accept`, { method: "POST", body: JSON.stringify({ name, password }) });
        onSignedIn(user);
      } else if (page.kind === "reset") {
        const { user } = await api<{ user: CurrentUser }>("/api/auth/password-reset/confirm", { method: "POST", body: JSON.stringify({ token: page.token, password }) });
        onSignedIn(user);
      } else if (mode === "signin") {
        const response = await fetch("/api/auth/login", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
        const body = (await response.json().catch(() => ({}))) as { user?: CurrentUser; message?: string; code?: string };
        if (!response.ok || !body.user) {
          setUnverified(body.code === "unverified");
          throw new Error(body.message ?? "Sign-in failed.");
        }
        onSignedIn(body.user);
      } else if (mode === "signup") {
        const body = await api<{ message: string }>("/api/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) });
        setNotice(body.message);
        setPassword("");
      } else {
        const body = await api<{ message: string }>("/api/auth/password-reset", { method: "POST", body: JSON.stringify({ email }) });
        setNotice(body.message);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    try {
      const body = await api<{ message: string }>("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }) });
      setNotice(body.message);
      setUnverified(false);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to resend.");
    } finally {
      setBusy(false);
    }
  }

  const heading = useMemo(() => {
    if (page.kind === "verify") return { title: "Activating your account", text: "One moment…" };
    if (page.kind === "invite") return { title: "Join your team on Qualnexa", text: invitation ? `${invitation.invitedBy ?? "An administrator"} invited ${invitation.email} as ${invitation.role.toLowerCase()}.` : "Checking your invitation…" };
    if (page.kind === "reset") return { title: "Choose a new password", text: "Other sessions of your account will be signed out." };
    if (mode === "signup") return { title: providers?.firstAccount ? "Create the administrator account" : "Create your account", text: providers?.firstAccount ? "This is a new Qualnexa workspace: the first account manages the team and the settings." : "Use your work email. You'll confirm it before signing in." };
    if (mode === "forgot") return { title: "Reset your password", text: "We'll email you a link to choose a new one." };
    return { title: "Sign in to Qualnexa", text: "Welcome back." };
  }, [page.kind, invitation, mode, providers?.firstAccount]);

  const showProviders = page.kind === "form" && mode !== "forgot" && (providers?.google || providers?.github);
  const needsName = page.kind === "invite" || (page.kind === "form" && mode === "signup");
  const needsEmail = page.kind === "form";
  const needsPassword = page.kind === "invite" || page.kind === "reset" || (page.kind === "form" && mode !== "forgot");
  const newPassword = page.kind !== "form" || mode === "signup";

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,1fr)]">
      <Brand />
      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-[400px]">
          <div className="mb-7">
            <div className="mb-6 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[15px] font-semibold tracking-tight lg:invisible"><ShieldCheck size={18} className="text-[var(--accent-strong)]" />Qualnexa</div>
              <a href="#/" className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--text-tertiary)] transition hover:text-[var(--text-primary)]"><ArrowLeft size={13} />Qualnexa home</a>
            </div>
            <h2 className="text-[24px] font-semibold tracking-tight">{heading.title}</h2>
            <p className="mt-1.5 text-[13px] leading-5 text-[var(--text-tertiary)]">{heading.text}</p>
          </div>

          {page.kind === "verify" ? (
            <div className="space-y-4">
              {busy && <div className="flex items-center gap-2 text-[13px] text-[var(--text-tertiary)]"><Loader2 size={15} className="animate-spin" />Activating…</div>}
              {error && <Notice tone="error">{error}</Notice>}
              {error && <a href="#/login" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--accent-strong)]"><ArrowLeft size={13} />Back to sign in</a>}
            </div>
          ) : (
            <form onSubmit={(event) => void submit(event)} className="space-y-3.5">
              {showProviders && (
                <>
                  <div className="grid gap-2">
                    {providers?.google && (
                      <a href="/api/auth/oauth/google/start" className="flex h-10 items-center justify-center gap-2.5 rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] text-[13px] font-semibold transition hover:bg-[var(--fill-quinary)]"><GoogleMark />Continue with Google</a>
                    )}
                    {providers?.github && (
                      <a href="/api/auth/oauth/github/start" className="flex h-10 items-center justify-center gap-2.5 rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] text-[13px] font-semibold transition hover:bg-[var(--fill-quinary)]"><GitHubMark />Continue with GitHub</a>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.12em] text-[var(--text-quaternary)]"><span className="h-px flex-1 bg-[var(--hairline)]" />or with email<span className="h-px flex-1 bg-[var(--hairline)]" /></div>
                </>
              )}

              {needsName && <Field label="Name" icon={<User size={14} />} value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" autoComplete="name" required maxLength={100} />}
              {needsEmail && <Field label="Work email" icon={<Mail size={14} />} type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" autoComplete="email" required />}
              {needsPassword && (
                <div>
                  <Field label={newPassword ? "Password" : "Password"} icon={<KeyRound size={14} />} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={newPassword ? "At least 10 characters" : "••••••••••"} autoComplete={newPassword ? "new-password" : "current-password"} required minLength={newPassword ? 10 : undefined} />
                  {newPassword && password && <PasswordMeter value={password} />}
                  {page.kind === "form" && mode === "signin" && (
                    <button type="button" onClick={() => { setMode("forgot"); setError(null); setNotice(null); }} className="mt-1.5 text-[11.5px] font-semibold text-[var(--accent-strong)]">Forgot password?</button>
                  )}
                </div>
              )}

              {error && <Notice tone="error">{error}{unverified && <> <button type="button" onClick={() => void resend()} className="font-semibold underline">Resend activation email</button>{devMailbox && <> · <a href="#/auth/mailbox" className="font-semibold underline">open the dev mailbox</a></>}</>}</Notice>}
              {notice && <Notice tone="success">{notice}</Notice>}
              {devMailbox && (notice || mode === "signup") && <Notice tone="info">Development mode: emails are kept in the <a className="font-semibold underline" href="#/auth/mailbox">local dev mailbox</a>. An administrator can connect Resend in Settings → Email.</Notice>}

              <button type="submit" disabled={busy || (page.kind === "invite" && !invitation)} className="flex h-10 w-full items-center justify-center gap-2 rounded-[12px] bg-[var(--accent-strong)] text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(10,132,255,0.25)] transition hover:bg-[var(--accent-strong-hover)] disabled:opacity-50">
                {busy ? <Loader2 size={15} className="animate-spin" /> : page.kind === "invite" || mode === "signup" ? <UserPlus size={15} /> : page.kind === "reset" ? <KeyRound size={15} /> : mode === "forgot" ? <Mail size={15} /> : <LogIn size={15} />}
                {page.kind === "invite" ? "Join the team" : page.kind === "reset" ? "Save new password" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}
              </button>

              {page.kind === "form" && (
                <div className="pt-1 text-center text-[12.5px] text-[var(--text-tertiary)]">
                  {mode === "signin" ? (
                    <>New here? <button type="button" onClick={() => { setMode("signup"); setError(null); setNotice(null); }} className="font-semibold text-[var(--accent-strong)]">Create an account</button></>
                  ) : (
                    <button type="button" onClick={() => { setMode("signin"); setError(null); setNotice(null); }} className="inline-flex items-center gap-1 font-semibold text-[var(--accent-strong)]"><ArrowLeft size={13} />Back to sign in</button>
                  )}
                </div>
              )}
              {page.kind !== "form" && <a href="#/login" className="block pt-1 text-center text-[12.5px] font-semibold text-[var(--accent-strong)]">Back to sign in</a>}
              {page.kind === "form" && mode === "signup" && !providers?.firstAccount && !providers?.openSignup && (
                <p className="text-center text-[11.5px] leading-5 text-[var(--text-quaternary)]">Only invited people and allowed email domains can join this workspace.</p>
              )}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
