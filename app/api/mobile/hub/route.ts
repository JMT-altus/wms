import { NextResponse } from "next/server";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { getModuleAccessFor } from "@/lib/auth/module-access";
import { MODULES } from "@/lib/nav-modules";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/**
 * GET /api/mobile/hub — the module tiles the signed-in person may open, for the
 * mobile hub. Same rules and order as the web hub (app/(app)/hub/page.tsx):
 * the modules they can access, then Admin & Master Setup (admins only), then
 * Forms, then HR. Read-only; the phone only draws what this returns.
 */
export async function GET(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = auth.employee;
  const access = await getModuleAccessFor(me);

  const visible = MODULES.filter(
    (m) => access[m.id]?.allowed && !m.hiddenFromHub && m.id !== "hr" && m.id !== "forms",
  );
  const formsModule = MODULES.find((m) => m.id === "forms");
  const hrModule = MODULES.find((m) => m.id === "hr");

  const tiles = [
    ...visible.map((m) => ({ key: m.id, label: m.label, tagline: m.tagline, href: m.landing })),
    // Admins only, as on the web hub: every /master-setup page requires admin.
    ...(me.isAdmin
      ? [{ key: "admin", label: "Admin & Master Setup", tagline: "Products, customers, libraries, permissions & data import.", href: "/master-setup" }]
      : []),
    ...(formsModule && access.forms?.allowed
      ? [{ key: formsModule.id, label: formsModule.label, tagline: formsModule.tagline, href: formsModule.landing }]
      : []),
    ...(hrModule && access.hr?.allowed
      ? [{ key: hrModule.id, label: hrModule.label, tagline: hrModule.tagline, href: hrModule.landing }]
      : []),
  ];

  return NextResponse.json(
    { firstName: me.name.split(" ")[0] ?? me.name, tiles },
    { headers: MOBILE_CORS },
  );
}
