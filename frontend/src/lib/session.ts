export const UNAUTHORIZED_EVENT = "qualnexa:unauthorized";

let installed = false;

/**
 * Watches every fetch: a 401 from the API (outside /api/auth) means the
 * session ended, so the app goes back to the sign-in screen.
 */
export function installSessionWatcher(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await original(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    if (response.status === 401 && url.includes("/api/") && !url.includes("/api/auth/")) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }

    return response;
  };
}

/** JSON request with a readable error message. */
export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "include",
    headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
  }).catch((cause: unknown) => {
    // The browser only says "Failed to fetch".
    if (cause instanceof TypeError) throw new Error("The connection with Qualnexa was lost. Check your internet and try again.");
    throw cause;
  });
  const payload = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(payload.message ?? `Request failed (${response.status}).`);
  return payload;
}
