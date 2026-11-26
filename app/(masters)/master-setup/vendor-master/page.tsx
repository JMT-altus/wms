import { requireFormsViewer } from "@/lib/auth/forms-access";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import type { SearchParams } from "@/lib/tally/list-params";
import { loadVendorMasterScreen } from "@/components/forms/tally/vendor-screens";

export const dynamic = "force-dynamic";

/** Vendor Master in Admin & Master Setup: admin (the layout) and the Forms module (checked here before any query). */
export default async function VendorMasterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireFormsViewer();
  return (
    <div data-wide-page>
      {await loadVendorMasterScreen({ viewer, searchParams: await searchParams, base: FORMS_ROUTES.masterSetupVendors, eyebrow: "Admin & Master Setup" })}
    </div>
  );
}
