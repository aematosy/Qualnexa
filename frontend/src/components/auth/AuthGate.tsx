import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import type {
  CurrentUser,
} from "../../types/auth";

import {
  UNAUTHORIZED_EVENT,
} from "../../lib/session";

import {
  isAppLink,
  resolvePublicView,
} from "../../lib/public-route";

import {
  Logo,
} from "../shell/Logo";

import {
  forgetAll,
} from "../../lib/remembered";

const DevMailbox = lazy(async () => ({ default: (await import("./DevMailbox")).DevMailbox }));
const AuthScreen = lazy(async () => ({ default: (await import("./AuthScreen")).AuthScreen }));
const LandingPage = lazy(async () => ({ default: (await import("../landing/LandingPage")).LandingPage }));

// Screen to open after signing in. Kept for the tab, because signing in with
// Google or GitHub leaves the page and comes back to the root.
const RETURN_TO = "qualnexa-return-to";

function takeReturnTo(): string | null {
  const target = sessionStorage.getItem(RETURN_TO);
  sessionStorage.removeItem(RETURN_TO);
  return target && isAppLink(target) ? target : null;
}

const RETRY_MS = 3_000;

function Opening({ unavailable = false }: { unavailable?: boolean }) {
  return (
    <div className="qn-late flex min-h-screen flex-col items-center justify-center gap-4" role="status" aria-label="Loading Qualnexa">
      <span className="animate-pulse"><Logo size={34} /></span>
      {unavailable && <p className="text-sm text-gray-500 dark:text-gray-400">Qualnexa is not available right now. Trying again…</p>}
    </div>
  );
}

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
  // The backend or its database does not answer.
  const [unavailable, setUnavailable] = useState(false);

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
    let retry: number | undefined;

    const load = () => void fetch("/api/auth/me", { credentials: "include" })
      .then(async (response) => {
        // Not an answer about the session: whoever is signed in still is.
        if (response.status >= 500) throw new Error("unavailable");
        const current = response.ok ? ((await response.json()) as { user: CurrentUser }).user : null;
        if (current) {
          const target = takeReturnTo();
          if (target && !isAppLink(window.location.hash)) window.location.hash = target;
        }
        setUnavailable(false);
        setUser(current);
      })
      .catch(() => {
        setUnavailable(true);
        retry = window.setTimeout(load, RETRY_MS);
      });

    load();
    return () => window.clearTimeout(retry);
  }, []);

  useEffect(() => {
    if (user !== null) return;
    forgetAll();
    if (isAppLink(hash)) sessionStorage.setItem(RETURN_TO, hash);
    // Back on the public page without signing in: the link is no longer wanted.
    else if (resolvePublicView(hash, false, false).view === "landing") sessionStorage.removeItem(RETURN_TO);
  }, [user, hash]);

  const onSignedIn = useCallback((signedIn: CurrentUser) => {
    window.location.hash = takeReturnTo() ?? "#/";
    setUser(signedIn);
  }, []);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => undefined);
    window.location.hash = "#/login";
    setSessionLost(true);
    setUser(null);
  }, []);

  if (user === undefined) return <Opening unavailable={unavailable} />;

  const route = resolvePublicView(hash, user !== null, sessionLost);

  function screen() {
    if (route.view === "mailbox") return <DevMailbox />;
    if (route.view === "auth") {
      // The sign-in form stays mounted across #/login ⇄ #/signup; pages from emails remount per link.
      return <AuthScreen key={route.page.kind === "form" ? `form:${route.page.error ?? ""}` : hash} page={route.page} onSignedIn={onSignedIn} />;
    }
    if (route.view === "landing" || !user) return <LandingPage />;
    return children({ user, setUser, signOut });
  }

  return <Suspense fallback={<Opening />}>{screen()}</Suspense>;
}
