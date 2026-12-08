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
} from "./AuthScreen";

import {
  LandingPage,
} from "../landing/LandingPage";

import {
  resolvePublicView,
} from "../../lib/public-route";

export interface Session {
  user: CurrentUser;
  /** Replaces the signed-in user (after a profile change). */
  setUser: (user: CurrentUser) => void;
  signOut: () => Promise<void>;
}

/**
 * Nothing of the workspace is shown without a session: the gate loads the
 * current user and, without one, shows the public landing page (fresh visit)
 * or the sign-in screen (`#/login`, `#/signup`, or a session that ended while
 * in use). It also handles the pages opened from emails.
 */
export function AuthGate({ children }: { children: (session: Session) => ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null | undefined>(undefined);
  const [hash, setHash] = useState(() => window.location.hash);
  // Set when a session ends while Qualnexa is open: show the form, not the landing.
  const [sessionLost, setSessionLost] = useState(false);

  useEffect(() => {
    const onHash = () => {
      const next = window.location.hash;
      setHash(next);
      // Choosing the home page (e.g. "Qualnexa home" on the form) shows the landing again.
      if (next === "" || next === "#/" || next === "#") setSessionLost(false);
    };
    const onUnauthorized = () => {
      setUser((current) => {
        if (current) setSessionLost(true);
        return null;
      });
    };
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
    setSessionLost(true);
    setUser(null);
    window.location.hash = "#/login";
  }, []);

  if (user === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[13px] text-[var(--text-tertiary)]">
        <Loader2 size={16} className="mr-2 animate-spin" />Loading Qualnexa…
      </div>
    );
  }

  const route = resolvePublicView(hash, user !== null, sessionLost);

  if (route.view === "mailbox") {
    return <DevMailbox />;
  }

  if (route.view === "auth") {
    // The sign-in form stays mounted across #/login ⇄ #/signup; pages from emails remount per link.
    return <AuthScreen key={route.page.kind === "form" ? `form:${route.page.error ?? ""}` : hash} page={route.page} onSignedIn={onSignedIn} />;
  }

  if (route.view === "landing" || !user) {
    return <LandingPage />;
  }

  return <>{children({ user, setUser, signOut })}</>;
}
