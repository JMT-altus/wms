import { requireAdmin } from "@/lib/auth/current";
import { requireModuleAccess } from "@/lib/auth/module-access";
import { listClientMasterRows } from "@/lib/queries/client-kyc";
import { listClientBulkOptions } from "@/lib/queries/client-bulk-options";
import { listDuplicateReviews } from "@/lib/queries/customer-duplicate-reviews";
import { listEmployeeOptions } from "@/lib/queries/employees";
import { allWithDbRetry } from "@/lib/db/retry";
import { ClientMasterTable } from "@/components/forms/client-master-table";

export const dynamic = "force-dynamic";

/**
 * Customer Master, in Admin & Master Setup — the Client Master's screen over the same `customer_masters` register
 * (/forms/customer-master forwards here). One component, one query, one edit path: nothing is duplicated, and a
 * customer Tally Data Import adds shows up on the next load.
 *
 * The gate is unchanged: the Forms module and admin. The Client Master in the Forms rail is the same table for every
 * Forms user. `data-wide-page` gives this wide table the content width it had in Forms (see the Master Setup layout).
 */
export default async function CustomerMasterPage() {
  await requireModuleAccess("forms");
  const me = await requireAdmin();
  const [clients, salesPeople, bulk, duplicateReviews] = await allWithDbRetry([
    ["customer master", listClientMasterRows],
    ["sales people", listEmployeeOptions],
    ["bulk import options", listClientBulkOptions],
    ["duplicate reviews", listDuplicateReviews],
  ] as const);

  return (
    <div data-wide-page>
      <ClientMasterTable
        clients={clients}
        salesPeople={salesPeople}
        bulkOptions={bulk.options}
        duplicateReviews={duplicateReviews}
        title="Customer Master"
        csvName="customer-master"
        canManage={me.isAdmin}
      />
    </div>
  );
}
