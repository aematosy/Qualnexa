/**
 * What a browser without (or with) a session sees, decided from the URL hash.
 * Pure functions: the auth gate and the landing page use them, tests cover them.
 */

export type AuthMode = "signin" | "signup";

export type AuthPage =
  | { kind: "form"; error?: string; mode?: AuthMode }
  | { kind: "verify" | "invite" | "reset"; token: string }
  | { kind: "mailbox" };

export type PublicView =
  | { view: "app" }
  | { view: "landing" }
  | { view: "mailbox" }
  | { view: "auth"; page: AuthPage };

/** Reads `#/auth/<page>?token=…`, `#/login?error=…` and `#/signup`. */
export function authPageFromHash(hash: string): AuthPage | undefined {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  if (path === "/auth/mailbox") return { kind: "mailbox" };
  const page = /^\/auth\/(verify|invite|reset)$/.exec(path)?.[1] as "verify" | "invite" | "reset" | undefined;
  if (page) return { kind: page, token: params.get("token") ?? "" };
  if (path === "/login") return { kind: "form", error: params.get("error") ?? undefined, mode: "signin" };
  if (path === "/signup") return { kind: "form", mode: "signup" };
  return undefined;
}

/** A link to a screen inside the app, such as the report an alert email points to. */
export function isAppLink(hash: string): boolean {
  return /^#\/[^/?]/.test(hash) && authPageFromHash(hash) === undefined;
}

/**
 * - the dev mailbox and links from emails work with or without a session;
 * - with a session, the app;
 * - `#/login`, `#/signup`, a link to a screen of the app, or a session that
 *   ended while in use: the sign-in screen;
 * - otherwise (a fresh visit): the public landing page, or the form when this
 *   Qualnexa is published for a team, which needs no presentation.
 */
export function resolvePublicView(hash: string, hasSession: boolean, sessionLost: boolean, hosted = false): PublicView {
  const page = authPageFromHash(hash);
  if (page?.kind === "mailbox") return { view: "mailbox" };
  if (page && page.kind !== "form") return { view: "auth", page };
  if (hasSession) return { view: "app" };
  if (page) return { view: "auth", page };
  if (sessionLost || isAppLink(hash)) return { view: "auth", page: { kind: "form", mode: "signin" } };
  return hosted ? { view: "auth", page: { kind: "form" } } : { view: "landing" };
}

export interface RegistrationPolicy {
  firstAccount: boolean;
  openSignup: boolean;
}

export interface LandingCta {
  label: string;
  href: string;
}

export interface LandingCtas {
  primary: LandingCta;
  secondary?: LandingCta;
  note?: string;
}

const SIGN_IN: LandingCta = { label: "Sign in", href: "#/login" };

/** The landing's calls to action follow the workspace's real registration policy. */
export function landingCtas(policy: RegistrationPolicy | null | undefined): LandingCtas {
  if (policy?.firstAccount) {
    return { primary: { label: "Set up your workspace", href: "#/signup" }, note: "The first account becomes the administrator." };
  }
  if (policy?.openSignup) {
    return { primary: { label: "Create account", href: "#/signup" }, secondary: SIGN_IN };
  }
  return { primary: SIGN_IN, note: "Invitation only: ask an administrator of your workspace for access." };
}
