/**
 * Deactivate / Activate and Delete permanently on the Customer Master: what the
 * browser and the server share — limits, the typed confirmation word, the
 * result shapes and the sheets of the "deleted customers" Excel.
 *
 * No database here (see ./customer-manage.ts for the writes), so the screen can
 * import it without pulling the postgres driver into the browser bundle.
 */

/** The most customers one call takes. The screen sends a longer selection in parts of this size. */
export const MANAGE_LIMITS = {
  /** Deactivate / Activate. */
  setActive: 500,
  /** The link check before Delete permanently (a read). */
  check: 200,
  /** Delete permanently: each part is one transaction, every customer in it re-checked under a row lock. */
  delete: 100,
} as const;

/** What has to be typed before Delete permanently runs, checked on the server as well. */
export const DELETE_WORD = "DELETE";

export const ONLY_ADMINS_ACTIVE = "Only admins can activate or deactivate customers.";
export const ONLY_ADMINS_MANAGE = "Only admins can deactivate or delete customers.";

/** The audit log's `scope` for these events (settings_events). */
export const CUSTOMER_AUDIT_SCOPE = "customer_master";
export type CustomerAuditEvent = "activated" | "deactivated" | "deleted";

export interface CustomerIdentity {
  id: string;
  name: string;
  code: string | null;
  gstin: string | null;
}

export interface CheckedCustomer extends CustomerIdentity {
  isActive: boolean;
  /** Why it cannot be deleted; empty when it can. */
  reasons: string[];
}

export type CheckForDeleteResult =
  | { ok: true; deletable: CheckedCustomer[]; blocked: CheckedCustomer[]; missing: string[] }
  | { ok: false; error: string };

export type SetActiveResult =
  | {
      ok: true;
      /** The customers this call changed. */
      changed: CustomerIdentity[];
      /** Ticked customers already in the wanted state, left as they were. */
      unchanged: number;
      /** Ticked ids no longer in the Customer Master. */
      missing: number;
      /** The time written to each changed customer's updated_at (ISO). */
      updatedAt: string;
    }
  | { ok: false; error: string };

export type Cell = string | number | boolean | null;
export type Rec = Record<string, Cell>;

/** One deleted customer and every detail row deleted with it, as it was just before. */
export interface DeletedCustomer {
  customer: Rec;
  contacts: Rec[];
  addresses: Rec[];
  bankAccounts: Rec[];
  products: Rec[];
  salesLines: Rec[];
  creditLimitEvents: Rec[];
}

export interface DeleteOutcome {
  deleted: DeletedCustomer[];
  /** Not deleted: linked records were found (at the check or again at the moment of deleting), or it was gone. */
  skipped: (CustomerIdentity & { reasons: string[] })[];
  /** The delete itself failed; nothing of that customer was removed. */
  failed: (CustomerIdentity & { error: string })[];
}

export type DeleteResult =
  | ({ ok: true; /** Who deleted them and when (ISO), for the Excel. */ deletedBy: string; deletedAt: string } & DeleteOutcome)
  | { ok: false; error: string };

/* ── The "deleted customers" Excel ───────────────────────────────────────── */

const HEADER: Record<string, string> = {
  name: "Company",
  code: "Customer Code",
  gstin: "GSTIN",
  panNo: "PAN No",
  tinNumber: "TIN Number",
  iecNumber: "IEC Number",
  msmeUdyamNo: "MSME Udyam No",
  kycStage: "KYC Stage",
  volumeClass: "Grade",
  referenceBy: "Reference",
  ifscSwift: "IFSC / SWIFT",
  accountNo: "Account No",
  pinCode: "Pin Code",
  gstPercent: "GST %",
  gstAmount: "GST Amount",
  customerPoNo: "Customer PO No",
  customerPoEmailDate: "Customer PO Email Date",
  tcRequired: "TC Required",
  tcsApplicable: "TCS Applicable",
  isActive: "Active",
  isPrimary: "Primary",
  salesRepName: "Sales Co-ordinator",
};

/** "creditPeriodDays" → "Credit Period Days", with the abbreviations above spelled as people write them. */
export function headerFor(key: string): string {
  if (HEADER[key]) return HEADER[key];
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Ids mean nothing in a sheet a person reads; the customer is named on every detail row instead. */
const DROP = new Set(["id", "customerMasterId", "customerId", "salesRepId", "createdById", "changedById", "designationId", "departmentId", "categoryId", "productId", "skuId", "linkedCustomerId"]);

function labelled(rec: Rec): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  for (const [k, v] of Object.entries(rec)) if (!DROP.has(k)) out[headerFor(k)] = v;
  return out;
}

export interface Sheet {
  name: string;
  rows: Record<string, Cell>[];
}

/**
 * The deleted customers as sheets: one row per customer, then one sheet per
 * kind of detail with the customer's code and name on each row. Every column
 * of each record is kept, so the file is a full copy of what was removed.
 */
export function deletedCustomerSheets(deleted: DeletedCustomer[], meta: { deletedAt: string; deletedBy: string }): Sheet[] {
  const who = (d: DeletedCustomer) => ({ "Customer Code": d.customer.code ?? null, Company: d.customer.name ?? null });
  const detail = (name: string, pick: (d: DeletedCustomer) => Rec[]): Sheet => ({
    name,
    rows: deleted.flatMap((d) => pick(d).map((r) => ({ ...who(d), ...labelled(r) }))),
  });
  return [
    {
      name: "Customers",
      rows: deleted.map((d) => ({ ...labelled(d.customer), "Deleted At": meta.deletedAt, "Deleted By": meta.deletedBy })),
    },
    detail("Contacts", (d) => d.contacts),
    detail("Addresses", (d) => d.addresses),
    detail("Bank Accounts", (d) => d.bankAccounts),
    detail("Products", (d) => d.products),
    detail("Sales Lines", (d) => d.salesLines),
    detail("Credit Limit History", (d) => d.creditLimitEvents),
  ];
}

/** "3 customers", "1 customer". */
export const customersLabel = (n: number) => `${n.toLocaleString("en-IN")} customer${n === 1 ? "" : "s"}`;

/** The first few names of a selection, for a confirmation: "A, B, C and 12 more". */
export function namesPreview(names: string[], shown = 5): string {
  if (names.length <= shown) {
    if (names.length <= 1) return names.join("");
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, shown).join(", ")} and ${(names.length - shown).toLocaleString("en-IN")} more`;
}
