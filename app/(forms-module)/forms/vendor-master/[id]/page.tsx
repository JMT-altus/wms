import { notFound, redirect } from "next/navigation";
import type { Route } from "next";
import { requireFormsViewer } from "@/lib/auth/forms-access";
import { getCurrentEmployee } from "@/lib/auth/current";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import { loadVendorScreen } from "@/components/forms/tally/vendor-screens";
import { SectionHead } from "@/components/forms/tally/ui";
import { vendor0146 } from "@/lib/vendors/vendor-0146";
import { loadVendorDetailsPage } from "@/components/vendors/vendor-loaders";

export const dynamic = "force-dynamic";

/** One vendor at its Forms address: admins are sent to Master Setup; other Forms users view it here, read-only (see ../page.tsx). */
export default async function FormsVendorPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireFormsViewer();
  const { id } = await params;
  if ((await getCurrentEmployee())?.isAdmin) redirect(`${FORMS_ROUTES.masterSetupVendors}/${encodeURIComponent(id)}` as Route);
  if (await vendor0146()) {
    const page = await loadVendorDetailsPage({ id, readOnly: true });
    if (!page) notFound();
    return (
      <div>
        <SectionHead eyebrow="Forms · Masters · Vendor" title={page.name} lede={page.code ?? "No code"} back={{ href: FORMS_ROUTES.vendorMaster, label: "Vendor Master" }} />
        {page.body}
      </div>
    );
  }
  const screen = await loadVendorScreen({ viewer, id, base: FORMS_ROUTES.vendorMaster, eyebrow: "Forms · Masters · Vendor" });
  if (!screen) notFound();
  return screen;
}
