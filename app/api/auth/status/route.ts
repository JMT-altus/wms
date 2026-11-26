import { NextResponse } from "next/server";
import { getCurrentEmployee } from "@/lib/auth/current";

/**
 * Whether this browser is still signed in — asked by a screen whose server action failed, so it can tell an ended
 * session ("Your session has expired. Please log in again.") from any other failure (lib/auth/session-status.ts).
 *
 * NOT public: the middleware checks (and refreshes) the session before this runs, and answers a request without a
 * valid one with a redirect to /login, which the caller reads as "signed out". Here: 200 when signed in, 401 when the
 * session names no active employee, 503 when that can't be told (the database didn't answer) — never "signed out" by
 * mistake. Says nothing else about the person.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(): Promise<NextResponse> {
  try {
    const me = await getCurrentEmployee();
    const signedIn = !!me && me.isActive;
    return NextResponse.json({ signedIn }, { status: signedIn ? 200 : 401, headers: NO_STORE });
  } catch (err) {
    console.error("[auth/status] could not read the session", err instanceof Error ? err.message : err);
    return NextResponse.json({ signedIn: null }, { status: 503, headers: NO_STORE });
  }
}
