import Link from "next/link";
import type { Route } from "next";
import type { FormsViewer } from "@/lib/auth/forms-access";
import { VENDOR_SORTS, batchOptions, getVendor, listVendors } from "@/lib/queries/tally-ledger";
import { readListParams, type SearchParams } from "@/lib/tally/list-params";
import { DOCUMENT_SECTIONS, outstandingHref } from "@/lib/tally/sections";
import { BatchSource, KeyValues, SectionHead, fmtWhen } from "./ui";
import { VendorList } from "./vendor-list";

/**
 * Vendor Master's two screens — every vendor in `vendor_masters`, which Tally Data Import → Vendor Master fills.
 * Read-only: there is no vendor form in the WMS, so a vendor is corrected by fixing it in Tally and importing again (a
 * repeat import of the same vendor adds nothing).
 *
 * Shown in two places from this one implementation: Admin & Master Setup (admins) and the old Forms address (the other
 * Forms users, who cannot enter Master Setup). `base` is where the screen is being shown, so its filters, sorting,
 * pages and vendor links stay there. The page gates first; the queries require the `FormsViewer` proof.
 */
export async function loadVendorMasterScreen({ viewer, searchParams, base, eyebrow }: { viewer: FormsViewer; searchParams: SearchParams; base: Route; eyebrow: string }) {
  const params = readListParams(searchParams, VENDOR_SORTS, { sort: "name", dir: "asc" });
  const [page, batches] = await Promise.all([listVendors(viewer, params), batchOptions(viewer, "vendor-master")]);
  return (
    <div>
      <SectionHead eyebrow={eyebrow} title="Vendor Master" lede="Vendors brought in from Tally, with their GSTIN, PAN, contact details and the import that added them." />
      <VendorList page={page} params={params} batches={batches} base={base} />
    </div>
  );
}

/** One vendor: everything the import recorded, its source batch, and what in the ledgers names it. Null: no such vendor. */
export async function loadVendorScreen({ viewer, id, base, eyebrow }: { viewer: FormsViewer; id: string; base: Route; eyebrow: string }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const v = await getVendor(viewer, id);
  if (!v) return null;
  return (
    <div>
      <SectionHead eyebrow={eyebrow} title={v.name} lede={v.gstin ? `GSTIN ${v.gstin}` : "No GSTIN on record"} back={{ href: base, label: "Vendor Master" }} />
      <div className="grid grid-cols-2 max-lg:grid-cols-1 gap-4">
        <KeyValues
          title="Vendor"
          items={[
            ["Name", v.name],
            ["Code / alias", v.code],
            ["GSTIN", v.gstin],
            ["PAN", v.panNo],
            ["Tally group", v.tallyGroup],
            ["Phone", v.phone],
            ["Email", v.email],
            ["Address", v.address],
            ["State", v.state],
            ["Credit period", v.creditPeriodDays === null ? null : `${v.creditPeriodDays} days`],
            ["Status", v.isActive ? "Active" : "Inactive"],
            ["Created", fmtWhen(v.createdAt)],
          ]}
        />
        <div className="flex flex-col gap-4">
          <BatchSource batch={v.batch} categoryLabel="Vendor Master" />
          <KeyValues
            title="In the ledgers"
            items={[
              ...v.documents.map((d) => [DOCUMENT_SECTIONS[d.type].label, <Link key={d.type} href={DOCUMENT_SECTIONS[d.type].href} className="font-semibold text-[#0B4FB8] underline-offset-2 hover:underline">{d.n.toLocaleString("en-IN")} · open ledger</Link>] as const),
              ...(v.documents.length === 0 ? ([["Documents", "None name this vendor yet."]] as const) : []),
              ["Payable outstanding lines", v.outstandingLines > 0 ? <Link key="o" href={outstandingHref("payables")} className="font-semibold text-[#0B4FB8] underline-offset-2 hover:underline">{v.outstandingLines.toLocaleString("en-IN")} across all snapshots · open Payables</Link> : "None"],
            ]}
          />
        </div>
      </div>
    </div>
  );
}
