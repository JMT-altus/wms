import { notFound } from "next/navigation";
import { requireFormsViewer } from "@/lib/auth/forms-access";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import { loadVendorScreen } from "@/components/forms/tally/vendor-screens";

export const dynamic = "force-dynamic";

/** One vendor, in Admin & Master Setup: the same gate as the list. */
export default async function VendorPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireFormsViewer();
  const { id } = await params;
  const screen = await loadVendorScreen({ viewer, id, base: FORMS_ROUTES.masterSetupVendors, eyebrow: "Admin & Master Setup · Vendor" });
  if (!screen) notFound();
  return <div data-wide-page>{screen}</div>;
}
