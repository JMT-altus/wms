import { listClientMasterRows } from "@/lib/queries/client-kyc";
import { listClientBulkOptions } from "@/lib/queries/client-bulk-options";
import { listDuplicateReviews } from "@/lib/queries/customer-duplicate-reviews";
import { listEmployeeOptions } from "@/lib/queries/employees";
import { allWithDbRetry } from "@/lib/db/retry";
import { getCurrentEmployee } from "@/lib/auth/current";
import { ClientMasterTable } from "@/components/forms/client-master-table";

/**
 * Client Master — the list of everything Create New Client KYC has onboarded.
 * Same `customer_masters` rows, read through one query; no separate client
 * store and no second creation path (New client routes back to the KYC form).
 *
 * The history behind the Credit Limit column lives in its own section, next to
 * this one in the rail — see forms/client-kyc/credit-limit.
 */
export default async function ClientMasterPage() {
  // Sales people feed the edit dialog's Co-ordinator picker — Edit now opens
  // here rather than sending the user to /masters/customers.
  //
  // The bulk options are the lists behind Bulk Import's dropdown cells, from
  // the one loader the .xlsx template and the import itself also read.
  const [clients, salesPeople, bulk, duplicateReviews, me] = await allWithDbRetry([
    ["client master", listClientMasterRows],
    ["sales people", listEmployeeOptions],
    ["bulk import options", listClientBulkOptions],
    ["duplicate reviews", listDuplicateReviews],
    ["signed-in employee", getCurrentEmployee],
  ] as const);

  return (
    <ClientMasterTable
      clients={clients}
      salesPeople={salesPeople}
      bulkOptions={bulk.options}
      duplicateReviews={duplicateReviews}
      // Deactivate and Delete permanently are for admins only (checked again on the server).
      canManage={me?.isAdmin === true}
    />
  );
}
