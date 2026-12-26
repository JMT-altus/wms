import { notFound } from "next/navigation";
import { requireFormsViewer } from "@/lib/auth/forms-access";
import { requireAdmin } from "@/lib/auth/current";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import { loadVendorScreen } from "@/components/forms/tally/vendor-screens";
import { SectionHead } from "@/components/forms/tally/ui";
import { vendor0146 } from "@/lib/vendors/vendor-0146";
import { loadVendorDetailsPage } from "@/components/vendors/vendor-loaders";

export const dynamic = "force-dynamic";

/** One vendor, in Admin & Master Setup: the same gate as the list. */
export default async function VendorPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireFormsViewer();
  await requireAdmin();
  const { id } = await params;
  if (await vendor0146()) {
    const page = await loadVendorDetailsPage({ id, readOnly: false });
    if (!page) notFound();
    return (
      <div data-wide-page>
        <SectionHead eyebrow="Admin & Master Setup · Vendor" title={page.name} lede={page.code ?? "No code"} back={{ href: FORMS_ROUTES.masterSetupVendors, label: "Vendor Master" }} />
        {page.body}
      </div>
    );
  }
  const screen = await loadVendorScreen({ viewer, id, base: FORMS_ROUTES.masterSetupVendors, eyebrow: "Admin & Master Setup · Vendor" });
  if (!screen) notFound();
  return <div data-wide-page>{screen}</div>;
}
