/**
 * How two vendors are recognised as "the same" — one place, so the bulk import, the duplicate badges and the edit
 * warnings can never disagree. Vendors are compared with vendors only: a vendor that is also a customer is normal.
 *
 * Pure: no database, safe in the browser and on the server.
 */
import { companyKey, gstinKey, possibleDuplicateKey } from "@/lib/masters/customer-keys";
import type { DuplicateKind } from "@/lib/masters/customer-duplicates";

/**
 * The name key an import matches on and `vendor_masters.name_key` holds (unique): case, spaces and punctuation ignored.
 * The same key Tally Data Import has always written (lib/tally/values.ts `partyKey`) for any name with a letter or digit.
 */
export const vendorNameKey = (name: string | null | undefined): string => companyKey(name);

export { gstinKey };

/**
 * The looser key behind the amber "Possible duplicate" badge: also ignores bracketed text, a trailing "CR" or "DR", and
 * Pvt / Private / P. and Ltd / Limited.
 */
export const vendorPossibleKey = (name: string | null | undefined): string | null => possibleDuplicateKey(name, { dropDebitCredit: true });

export function vendorDuplicateKey(kind: DuplicateKind, row: { name: string; gstin: string | null }): string | null {
  return kind === "gstin" ? gstinKey(row.gstin) : vendorPossibleKey(row.name);
}

/** Tally's ledger ID as it is compared: trimmed, lower case. */
export const tallyIdKey = (v: string | null | undefined): string | null => {
  const k = (v ?? "").trim().toLowerCase();
  return k || null;
};

/** What the Duplicate GSTIN badge and the import preview say about purchase documents. */
export const GSTIN_PAIR_WARNING =
  "Purchase documents with this GSTIN will not link to a vendor automatically until it is corrected: Tally Data Import links a document to a vendor by GSTIN, and two vendors share it.";
