import { requireModuleAccess } from "@/lib/auth/module-access";
import { getTallyImportAccess } from "@/lib/auth/tally-import-access";
import { MasterPageHead } from "@/components/admin/master/page-head";
import { TallyImportShell } from "@/components/admin/master/tally-import-shell";
import { TallyImportDenied } from "@/components/forms/tally/import-denied";
import { listHistory } from "@/lib/queries/tally-import";

export const dynamic = "force-dynamic";

/**
 * Tally Data Import — the one place Tally files are imported, now a section of
 * the Forms module (it used to be under Admin & Master Setup; that URL
 * redirects here). It needs the Forms module, and then the sensitive
 * `tally.import` permission granted to the person in Field Permissions, admin
 * or not; without it an admin may still open it read-only to view the history,
 * unless the permission is set to Deny for them (lib/auth/tally-import-access.ts).
 * Anyone else is told so plainly. Every server action checks again.
 *
 * What an import writes is read by the sibling Forms sections (Customer and
 * Vendor Master, the seven document ledgers, Outstanding Balances); each batch
 * in the history opens its own page listing every row it recorded.
 */
export default async function TallyImportPage() {
  await requireModuleAccess("forms");
  const access = await getTallyImportAccess();
  if (!access.open) return <TallyImportDenied eyebrow="Forms · Tally" title="Tally Data Import" deniedForPerson={access.deniedForPerson} />;
  const history = await listHistory();

  return (
    <div>
      <MasterPageHead
        eyebrow="Forms · Tally"
        title="Tally Data Import"
        lede="Bring Tally masters, vouchers and outstanding balances into the WMS from Excel or CSV exports. Imported records appear in the matching Forms sections."
      />
      <TallyImportShell canImport={access.canImport} storageReady={history.storageReady} history={history.rows} />
    </div>
  );
}
