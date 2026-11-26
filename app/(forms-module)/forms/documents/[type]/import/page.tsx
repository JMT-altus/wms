import { notFound } from "next/navigation";
import { requireModuleAccess } from "@/lib/auth/module-access";
import { getTallyImportAccess } from "@/lib/auth/tally-import-access";
import { listHistory, salesOrderDetailsReady, salesOrderLinkOptions } from "@/lib/queries/tally-import";
import { DOCUMENT_SECTIONS } from "@/lib/tally/sections";
import { loadSalesOrderCatalogue } from "@/lib/queries/sales-order-fields";
import { SectionHead } from "@/components/forms/tally/ui";
import { TallyImportDenied } from "@/components/forms/tally/import-denied";
import { TallyImportShell } from "@/components/admin/master/tally-import-shell";
import { salesOrderDraftKey } from "@/lib/tally/sales-order-draft";

export const dynamic = "force-dynamic";

/**
 * Forms → Sales Orders → Import: Sales Orders from TallyPrime's Excel import
 * format. A screen of the Sales Orders section, not a module of its own — it
 * is the existing Tally import (same tables, same server actions, same
 * history) with the category fixed to Sales Orders.
 *
 * The gate is the Tally import's own (lib/auth/tally-import-access.ts): the
 * Forms module, then the sensitive `tally.import` permission granted to the
 * person, admin or not, to open it and to validate, match or import — checked
 * again on every server action. Without the permission an admin may open it
 * read-only (unless it is set to Deny for them): the master lists, used only
 * for matching, are then not sent. Anyone else is told so plainly.
 */
export default async function SalesOrderImportPage({ params }: { params: Promise<{ type: string }> }) {
  const me = await requireModuleAccess("forms");
  const { type } = await params;
  // Only Sales Orders have this screen; every other ledger imports through Tally Data Import.
  if (type !== "sales-orders") notFound();
  const access = await getTallyImportAccess();
  if (!access.open) return <TallyImportDenied eyebrow="Forms · Sales Orders" title="Import Sales Orders" deniedForPerson={access.deniedForPerson} />;
  const [history, linkOptions, detailsReady, fields] = await Promise.all([
    listHistory(50, "sales-orders"),
    access.canImport ? salesOrderLinkOptions() : Promise.resolve({ customers: [], products: [], ledgers: [] }),
    salesOrderDetailsReady(),
    // The field configuration of Admin & Master Setup → Sales Order Fields (TallyPrime's matrix as it is before 0128).
    loadSalesOrderCatalogue(),
  ]);
  const def = DOCUMENT_SECTIONS["sales-orders"];

  return (
    <div>
      <SectionHead
        eyebrow="Forms · Sales Orders"
        title="Import Sales Orders"
        lede="Upload Tally's Excel import format, or enter an order on the form. Every voucher becomes one order with all its product lines, ledgers, allocations, GST and party details, matched to the Customer Master and the Product Master. Nothing is saved until it has been validated and you have confirmed."
        back={{ href: def.href, label: def.label }}
      />
      {history.storageReady && !detailsReady && (
        <div role="status" className="mb-6 rounded-section px-5 py-4 text-ink-muted" style={{ fontSize: 14, background: "var(--color-amber-bg)", border: "1px solid color-mix(in srgb, var(--color-amber) 35%, transparent)" }}>
          <strong className="text-ink-strong">Database update 0127 needed.</strong> Orders can be checked and previewed, but importing stays off until the Sales Order details column is added, so none of an order&apos;s fields are dropped.
        </div>
      )}
      <TallyImportShell lockedCategory="sales-orders" canImport={access.canImport} storageReady={history.storageReady} history={history.rows} linkOptions={linkOptions} importBlocked={history.storageReady && !detailsReady ? "Importing needs database update 0127 first." : undefined} soSettings={fields.settings} soConfigVersion={fields.catalogue.version} draftKey={salesOrderDraftKey(me.id)} />
    </div>
  );
}
