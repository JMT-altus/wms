/**
 * Browser-side: has this browser's session ended? Asked after a server action fails, so a screen can say "Your session
 * has expired" instead of a generic failure (app/api/auth/status/route.ts). True only when the server says so — the
 * middleware's redirect to /login, or 401. A network failure or a server that can't tell (503) is NOT an ended session:
 * the screen then shows its own failure, with its reference.
 */
export async function sessionHasEnded(): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/status", { cache: "no-store", redirect: "manual", credentials: "same-origin" });
    if (res.type === "opaqueredirect" || res.status === 401) return true;
    if (res.redirected && new URL(res.url, window.location.href).pathname === "/login") return true;
    return false;
  } catch {
    return false;
  }
}

/** The log-in page, returning here afterwards. */
export function logInAgainHref(): string {
  const here = `${window.location.pathname}${window.location.search}`;
  return `/login?next=${encodeURIComponent(here)}`;
}

export const SESSION_ENDED_MESSAGE = "Your session has expired. Please log in again.";
