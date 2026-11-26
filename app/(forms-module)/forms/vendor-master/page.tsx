import { redirect } from "next/navigation";
import type { Route } from "next";
import { requireFormsViewer } from "@/lib/auth/forms-access";
import { getCurrentEmployee } from "@/lib/auth/current";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import type { SearchParams } from "@/lib/tally/list-params";
import { loadVendorMasterScreen } from "@/components/forms/tally/vendor-screens";

export const dynamic = "force-dynamic";

/**
 * Vendor Master moved to Admin & Master Setup. An admin arriving here (a bookmark, a link in a ledger) is sent there with
 * the same filters. Other Forms users cannot enter Master Setup, so they keep viewing the same read-only screen here.
 * Forms module access is the gate, as before.
 */
export default async function FormsVendorMasterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireFormsViewer();
  const sp = await searchParams;
  if ((await getCurrentEmployee())?.isAdmin) {
    const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (v === undefined ? [] : [v].flat().map((x) => [k, x])))).toString();
    redirect(`${FORMS_ROUTES.masterSetupVendors}${query ? `?${query}` : ""}` as Route);
  }
  return loadVendorMasterScreen({ viewer, searchParams: sp, base: FORMS_ROUTES.vendorMaster, eyebrow: "Forms · Masters" });
}
