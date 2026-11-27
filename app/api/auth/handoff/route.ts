import { NextResponse } from "next/server";
import { POST as createSession } from "@/app/api/auth/session/route";

// Node runtime (the session route verifies tokens with Firebase Admin).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Only a path inside this site: starts with one "/", no protocol, no backslash. */
function safeNext(raw: string | null): string {
  if (!raw || !/^\/(?!\/)[^\\\s]*$/.test(raw) || raw.length > 300) return "/hub";
  return raw;
}

/**
 * GET /api/auth/handoff?t=<one-time token>&next=<path> — opened by the JMT
 * mobile app in the phone's browser. The server exchanges the one-time custom
 * token for a Firebase ID token (the phone's browser never talks to Firebase),
 * then creates the normal web session with the same route the login form uses,
 * and sends the browser on to <next>.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? "";
  const next = safeNext(url.searchParams.get("next"));
  const toLogin = () => new NextResponse(null, { status: 303, headers: { Location: "/login" } });
  if (!token || token.length > 4000) return toLogin();

  // Server-to-Google exchange of the custom token for an ID token.
  let idToken: string | null = null;
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "")}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, returnSecureToken: true }),
      },
    );
    if (r.ok) idToken = ((await r.json()) as { idToken?: string }).idToken ?? null;
  } catch {
    idToken = null;
  }
  if (!idToken) return toLogin();

  // The same session creation the web login uses (checks the person is an active
  // employee, then sets the session cookie on the response).
  const session = await createSession(
    new Request(new URL("/api/auth/session", req.url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "user-agent": req.headers.get("user-agent") ?? "",
        "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "",
      },
      body: JSON.stringify({ idToken }),
    }),
  );
  if (!session.ok) return toLogin();

  // Relative redirect: the phone keeps the address it used for WMS.
  const res = new NextResponse(null, { status: 303, headers: { Location: next } });
  for (const cookie of session.headers.getSetCookie()) res.headers.append("set-cookie", cookie);
  return res;
}
