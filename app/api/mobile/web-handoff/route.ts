import { NextResponse } from "next/server";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin";

// Node runtime (Firebase Admin) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/** Only a path inside this site: starts with one "/", no protocol, no backslash. */
function safeNext(raw: unknown): string {
  if (typeof raw !== "string") return "/hub";
  if (!/^\/(?!\/)[^\\\s]*$/.test(raw) || raw.length > 300) return "/hub";
  return raw;
}

/**
 * POST /api/mobile/web-handoff — the phone's "open WMS in the browser, already
 * signed in". Verifies the phone's Firebase token, then returns a link to
 * /handoff with a short-lived custom token for the same Firebase user. That page
 * turns the token into the normal web session. Read-only for WMS data.
 */
export async function POST(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  let next = "/hub";
  try {
    const body = (await req.json()) as { next?: unknown };
    next = safeNext(body.next);
  } catch {
    // No body: go to the hub.
  }
  const uid = auth.employee.firebaseUid;
  if (!uid) {
    return NextResponse.json({ error: "not-enrolled" }, { status: 403, headers: MOBILE_CORS });
  }
  // The phone builds the link from the address it already uses for WMS, so the
  // server never has to guess its own public address.
  const token = await getFirebaseAdminAuth().createCustomToken(uid);
  return NextResponse.json({ token, next }, { headers: MOBILE_CORS });
}
