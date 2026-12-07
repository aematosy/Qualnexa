import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  Loader2,
} from "lucide-react";

import type {
  CurrentUser,
} from "../../types/auth";

import {
  UNAUTHORIZED_EVENT,
} from "../../lib/session";

import {
  DevMailbox,
} from "./DevMailbox";

import {
  AuthScreen,
  authPageFromHash,
  type AuthPage,
} from "./AuthScreen";

export interface Session {
  user: CurrentUser;
  /** Replaces the signed-in user (after a profile change). */
  setUser: (user: CurrentUser) => void;
  signOut: () => Promise<void>;
}

/**
 * Nothing of Qualnexa is shown without a session: the gate loads the
 * current user, shows the sign-in screen otherwise (and when a request
 * reports the session ended), and handles the pages opened from emails.
 */
export function AuthGate({ children }: { children: (session: Session) => ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null | undefined>(undefined);
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    const onUnauthorized = () => setUser(null);
    window.addEventListener("hashchange", onHash);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  useEffect(() => {
    void fetch("/api/auth/me", { credentials: "include" })
      .then(async (response) => setUser(response.ok ? ((await response.json()) as { user: CurrentUser }).user : null))
      .catch(() => setUser(null));
  }, []);

  const onSignedIn = useCallback((signedIn: CurrentUser) => {
    setUser(signedIn);
    window.location.hash = "#/";
  }, []);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => undefined);
    setUser(null);
    window.location.hash = "#/login";
  }, []);

  const page: AuthPage | undefined = authPageFromHash(hash);

  if (user === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[13px] text-[var(--text-tertiary)]">
        <Loader2 size={16} className="mr-2 animate-spin" />Loading Qualnexa…
      </div>
    );
  }

  if (page?.kind === "mailbox") {
    return <DevMailbox />;
  }

  // Links from emails work whether or not someone is signed in on this browser.
  if (page && page.kind !== "form") {
    return <AuthScreen key={hash} page={page} onSignedIn={onSignedIn} />;
  }

  if (!user) {
    return <AuthScreen key={hash} page={page ?? { kind: "form" }} onSignedIn={onSignedIn} />;
  }

  return <>{children({ user, setUser, signOut })}</>;
}
