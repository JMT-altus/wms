import { notFound, redirect } from "next/navigation";
import type { Route } from "next";
import { requireFormsViewer } from "@/lib/auth/forms-access";
import { getCurrentEmployee } from "@/lib/auth/current";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import { loadVendorScreen } from "@/components/forms/tally/vendor-screens";

export const dynamic = "force-dynamic";

/** One vendor at its Forms address: admins are sent to Master Setup; other Forms users view it here (see ../page.tsx). */
export default async function FormsVendorPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireFormsViewer();
  const { id } = await params;
  if ((await getCurrentEmployee())?.isAdmin) redirect(`${FORMS_ROUTES.masterSetupVendors}/${encodeURIComponent(id)}` as Route);
  const screen = await loadVendorScreen({ viewer, id, base: FORMS_ROUTES.vendorMaster, eyebrow: "Forms · Masters · Vendor" });
  if (!screen) notFound();
  return screen;
}
