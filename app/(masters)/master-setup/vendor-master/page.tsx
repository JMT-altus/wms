import { requireFormsViewer } from "@/lib/auth/forms-access";
import { requireAdmin } from "@/lib/auth/current";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import type { SearchParams } from "@/lib/tally/list-params";
import { loadVendorMasterScreen } from "@/components/forms/tally/vendor-screens";
import { vendor0146 } from "@/lib/vendors/vendor-0146";
import { Needs0146Note, loadVendorMaster } from "@/components/vendors/vendor-loaders";

export const dynamic = "force-dynamic";

/**
 * Vendor Master in Admin & Master Setup: admin (the layout, and again here) and the Forms module (checked before any
 * query). Once migration 0146 is in, the full Vendor Master — Table and Grid, New vendor, editing, Bulk Import,
 * duplicates. Before it, the read-only list it always had, with a note.
 */
export default async function VendorMasterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireFormsViewer();
  await requireAdmin();
  if (await vendor0146()) return <div data-wide-page>{await loadVendorMaster({ readOnly: false })}</div>;
  return (
    <div data-wide-page>
      <Needs0146Note />
      {await loadVendorMasterScreen({ viewer, searchParams: await searchParams, base: FORMS_ROUTES.masterSetupVendors, eyebrow: "Admin & Master Setup" })}
    </div>
  );
}
