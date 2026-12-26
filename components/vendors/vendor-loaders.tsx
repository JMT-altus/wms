import { listClientKycLookups, listKycDropdownOptions } from "@/lib/queries/client-kyc";
import { getVendorDetail, listVendorDuplicateReviews, listVendorMasterRows } from "@/lib/queries/vendor-master";
import { DEFAULT_GST_TYPES } from "@/lib/vendors/vendor-fields";
import { VendorMasterScreen } from "./vendor-master-screen";
import { VendorDetailsPage } from "./vendor-details-page";

/**
 * The Vendor Master's pages once migration 0146 is in. The page gates first (Admin & Master Setup: admin and the Forms
 * module; the Forms address: the Forms module), then calls one of these. `readOnly`: the view-only screen, with bank
 * account numbers hidden.
 */
export async function loadVendorMaster({ readOnly }: { readOnly: boolean }) {
  const [rows, reviews, lookups, dropdowns] = await Promise.all([
    listVendorMasterRows({ maskBank: readOnly }),
    listVendorDuplicateReviews(),
    listClientKycLookups(),
    listKycDropdownOptions(),
  ]);
  const gstTypes = lookups.gst_registration_type.length > 0 ? lookups.gst_registration_type : [...DEFAULT_GST_TYPES];
  return <VendorMasterScreen rows={rows} reviews={reviews} gstTypes={gstTypes} paymentTerms={dropdowns.kyc_payment_terms ?? []} readOnly={readOnly} />;
}

/** One vendor. Null: no such vendor. */
export async function loadVendorDetailsPage({ id, readOnly }: { id: string; readOnly: boolean }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const detail = await getVendorDetail(id, { maskBank: readOnly });
  if (!detail) return null;
  return { name: detail.row.name, code: detail.row.code, body: <VendorDetailsPage initial={detail} readOnly={readOnly} /> };
}

/** Shown above the list it has always had, until 0146 is applied. */
export function Needs0146Note() {
  return (
    <div className="rounded-section px-4 py-3 mb-3 border" style={{ background: "var(--color-amber-bg)", color: "var(--color-amber-deep)", borderColor: "color-mix(in srgb, var(--color-amber) 45%, transparent)", fontSize: 13.5 }}>
      <strong>The new Vendor Master starts once migration 0146 is applied.</strong> Until then this list stays read-only, as it was: New vendor,
      editing, Bulk Import and the duplicate checks switch on by themselves once 0146 is in.
    </div>
  );
}
