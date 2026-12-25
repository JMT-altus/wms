/**
 * "Fill blank fields only" — what a bulk-import row may add to a customer
 * that is already in the Customer Master.
 *
 * The one rule: a field that has a value is never changed. Only blank fields
 * are filled, and only from a non-blank cell. On top of that:
 * - the Yes/No fields (TCS Applicable, Test Certificate Needed, Focused View,
 *   Status) are never touched: "No" is a value, and a blank cell means No, so
 *   there is no telling a blank from an answer;
 * - a list field (Tags, Customer Type, Industry Type, Product Types) is filled
 *   only when it is empty;
 * - 0 is a value: Credit Days 0 is not blank;
 * - the primary contact is filled only when it is the same person (same name,
 *   or either name blank), the primary address only when it is the same
 *   address (same type, and the same street or either street blank), and the
 *   primary bank account only when it is the same account (same number, or
 *   either number blank) — so two people's or two places' details are never
 *   mixed into one record. A customer with no contact, address or bank
 *   account gets the row's as a new one.
 *
 * Pure: the import reads the records and writes the patches.
 */
import type { KycValues } from "./client-kyc-rows";

const blank = (v: unknown): boolean =>
  v === null || v === undefined || (typeof v === "string" && v.trim() === "");

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") === (b ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The `customer_masters` columns fill reads. */
export interface FillCustomer {
  salesRepId: string | null;
  volumeClass: string | null;
  exportClient: string | null;
  referenceBy: string | null;
  customerTypes: string[];
  industryTypes: string[];
  tags: string[];
  gstin: string | null;
  state: string | null;
  website: string | null;
  gstRegistrationType: string | null;
  panNo: string | null;
  tinNumber: string | null;
  msmeUdyamNo: string | null;
  iecNumber: string | null;
  currency: string | null;
  country: string | null;
  creditLimit: string | null;
  creditPeriodDays: number | null;
  paymentTerms: string | null;
  freightCharges: string | null;
  transporter: string | null;
  quantityDeviation: string | null;
  otherReferences: string | null;
  notes: string | null;
  city: string | null;
}

/** customer column → [the label the report shows, the row's value]. */
function incomingCustomer(v: KycValues): [keyof FillCustomer, string, unknown][] {
  const billingCity =
    v.addresses.find((a) => a.addressType === "billing" && a.city)?.city ?? null;
  return [
    ["salesRepId", "Sales Co-ordinator", v.salesRepId],
    ["volumeClass", "Grade", v.grade],
    ["exportClient", "Export", v.exportClient],
    ["referenceBy", "Reference", v.reference],
    ["customerTypes", "Customer Type", v.customerTypes],
    ["industryTypes", "Industry Type", v.industryTypes],
    ["tags", "Tags", v.tags],
    ["gstin", "GSTIN", v.gstin],
    ["state", "State", v.state],
    ["website", "Website", v.website],
    ["gstRegistrationType", "GST Registration Type", v.gstRegistrationType],
    ["panNo", "PAN / IT No", v.panNo],
    ["tinNumber", "TIN No", v.tinNumber],
    ["msmeUdyamNo", "MSME / Udyam No", v.msmeUdyamNo],
    ["iecNumber", "IEC Code", v.iecNumber],
    ["currency", "Currency", v.currency],
    ["country", "Country", v.country],
    ["creditLimit", "Credit Limit", v.creditLimit === null ? null : String(v.creditLimit)],
    ["creditPeriodDays", "Credit Days", v.creditDays],
    ["paymentTerms", "Payment Terms", v.paymentTerms],
    ["freightCharges", "Freight Charges", v.freightCharges],
    ["transporter", "Transporter", v.transporter],
    ["quantityDeviation", "Quantity Deviation", v.quantityDeviation],
    ["otherReferences", "Other References", v.otherReferences],
    ["notes", "Client Notes", v.notes],
    ["city", "City", billingCity],
  ];
}

/** The customer's blank fields the row can fill: a patch for `customer_masters`, and their labels. */
export function fillCustomer(
  current: FillCustomer,
  v: KycValues,
): { patch: Partial<FillCustomer>; filled: string[] } {
  const patch: Record<string, unknown> = {};
  const filled: string[] = [];
  for (const [column, label, value] of incomingCustomer(v)) {
    const now = current[column];
    if (Array.isArray(now)) {
      if (now.length === 0 && Array.isArray(value) && value.length > 0) {
        patch[column] = value;
        filled.push(label);
      }
      continue;
    }
    if (blank(now) && !blank(value)) {
      patch[column] = value;
      filled.push(label);
    }
  }
  return { patch: patch as Partial<FillCustomer>, filled };
}

/* ── The primary contact, address and bank account ───────────────────────── */

export type ChildFill<P> =
  | { kind: "none" }
  | { kind: "insert" }
  | { kind: "update"; patch: P; filled: string[] }
  /** The saved one is someone or somewhere else: left as it is. */
  | { kind: "different"; note: string };

export interface FillContact {
  firstName: string | null;
  lastName: string | null;
  contactNo: string | null;
  email: string | null;
  designationId: string | null;
  departmentId: string | null;
  notes: string | null;
}

const contactName = (c: { firstName: string | null; lastName: string | null }) =>
  [c.firstName, c.lastName].filter((x) => !blank(x)).join(" ");

function fillFields<T extends object>(
  current: T,
  incoming: T,
  labels: Record<keyof T & string, string>,
): { patch: Partial<T>; filled: string[] } {
  const patch: Partial<T> = {};
  const filled: string[] = [];
  for (const k of Object.keys(labels) as (keyof T & string)[]) {
    if (blank(current[k]) && !blank(incoming[k])) {
      patch[k] = incoming[k];
      filled.push(labels[k]);
    }
  }
  return { patch, filled };
}

/** The row's contact against the customer's primary one (null when it has none). */
export function fillContact(
  current: FillContact | null,
  incoming: FillContact | undefined,
): ChildFill<Partial<FillContact>> {
  if (!incoming) return { kind: "none" };
  if (!current) return { kind: "insert" };
  const a = contactName(current);
  const b = contactName(incoming);
  if (a && b && !same(a, b)) {
    return { kind: "different", note: `Contact kept: ${a} is not ${b}.` };
  }
  const { patch, filled } = fillFields(current, incoming, {
    firstName: "Contact First Name",
    lastName: "Contact Last Name",
    contactNo: "Contact No",
    email: "Contact Email",
    designationId: "Designation",
    departmentId: "Department",
    notes: "Contact Notes",
  });
  return filled.length > 0 ? { kind: "update", patch, filled } : { kind: "none" };
}

export interface FillAddress {
  addressType: string;
  line1: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  pinCode: string | null;
  email: string | null;
}

/** The row's address against the customer's primary (oldest) one. */
export function fillAddress(
  current: FillAddress | null,
  incoming: FillAddress | undefined,
): ChildFill<Partial<Omit<FillAddress, "addressType">>> {
  if (!incoming) return { kind: "none" };
  if (!current) return { kind: "insert" };
  if (current.addressType !== incoming.addressType) {
    return { kind: "different", note: "Address kept: the saved one is a different address type." };
  }
  if (!blank(current.line1) && !blank(incoming.line1) && !same(current.line1, incoming.line1)) {
    return { kind: "different", note: "Address kept: the saved street address is different." };
  }
  const { patch, filled } = fillFields<Omit<FillAddress, "addressType">>(current, incoming, {
    line1: "Street Address",
    city: "City",
    state: "Address State",
    country: "Address Country",
    pinCode: "Pin Code",
    email: "Address Email",
  });
  return filled.length > 0 ? { kind: "update", patch, filled } : { kind: "none" };
}

export interface FillBank {
  accountName: string | null;
  bankName: string | null;
  accountNo: string | null;
  ifscSwift: string | null;
  branch: string | null;
  accountType: string | null;
}

/** The row's bank account against the customer's primary one. */
export function fillBank(
  current: FillBank | null,
  incoming: FillBank | undefined,
): ChildFill<Partial<FillBank>> {
  if (!incoming) return { kind: "none" };
  if (!current) return { kind: "insert" };
  if (!blank(current.accountNo) && !blank(incoming.accountNo) && !same(current.accountNo, incoming.accountNo)) {
    return { kind: "different", note: "Bank account kept: the saved account number is different." };
  }
  const { patch, filled } = fillFields(current, incoming, {
    accountName: "Account Name",
    bankName: "Bank Name",
    accountNo: "Account No",
    ifscSwift: "IFSC / SWIFT",
    branch: "Branch",
    accountType: "Account Type",
  });
  return filled.length > 0 ? { kind: "update", patch, filled } : { kind: "none" };
}

/**
 * The record a customer's "primary" contact or bank account is: the one marked
 * primary, else the oldest. An address has no primary mark: the oldest.
 */
export function pickPrimary<
  T extends { isPrimary?: boolean; createdAt: Date | string; sortOrder: number },
>(rows: readonly T[]): T | null {
  if (rows.length === 0) return null;
  const marked = rows.find((r) => r.isPrimary);
  if (marked) return marked;
  return [...rows].sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.sortOrder - b.sortOrder,
  )[0]!;
}
