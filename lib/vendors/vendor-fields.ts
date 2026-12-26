/**
 * Every main field of a Vendor Master record — one list that the import, the export, the screens and the server read,
 * so they can never disagree about what a field is called, where it is saved or which Tally column it comes from.
 *
 *   - A main field lives in one place only: the vendor itself, its primary contact, its primary address or its primary
 *     bank account. Its Tally columns are never also kept among the other Tally fields, so the two can never show
 *     different values.
 *   - Any field but Vendor name can be blank. A format is checked only when a value is entered: GSTIN, PAN, email, a
 *     6-digit pin code (unless the country is set and is not India), IFSC, credit days of 0 or more, a state from the
 *     state list.
 *
 * Pure: no database, safe in the browser and on the server.
 */
import { GST_STATES, isPlausibleGstin } from "@/lib/masters/gstin";

export type VendorTarget = "vendor" | "contact" | "address" | "bank";
export type VendorKind = "name" | "text" | "int" | "bool" | "state" | "gstType";
export type VendorFormat = "gstin" | "pan" | "email" | "emails" | "pin" | "ifsc";

export interface VendorField {
  key: string;
  label: string;
  target: VendorTarget;
  /** The column's property on its table (vendorMasterFull, vendorContacts, vendorAddresses, vendorBankAccounts). */
  column: string;
  kind: VendorKind;
  max: number;
  format?: VendorFormat;
  /** The Tally headings it is read from, the first filled one winning. The export writes it under the first. */
  tally?: readonly string[];
  /** Shown, never edited on screen: Tally's own ledger ID, which is how a re-import finds the vendor. */
  readOnly?: boolean;
  /** "Not Applicable" and "Unknown" read as blank. */
  naBlank?: boolean;
}

const f = (key: string, label: string, target: VendorTarget, column: string, kind: VendorKind, max: number, extra: Partial<VendorField> = {}): VendorField => ({
  key,
  label,
  target,
  column,
  kind,
  max,
  ...extra,
});

export const VENDOR_FIELDS: readonly VendorField[] = [
  f("name", "Vendor name", "vendor", "name", "name", 200, { tally: ["$Name"] }),
  f("tallyGuid", "Tally ID", "vendor", "tallyGuid", "text", 100, { tally: ["$GUID"], readOnly: true }),
  f("gstin", "GSTIN", "vendor", "gstin", "text", 20, { format: "gstin", tally: ["$_PartyGSTIN"] }),
  f("otherGstin", "Other GSTIN", "vendor", "otherGstin", "text", 20, { format: "gstin", tally: ["$PartyGSTIN"] }),
  f("gstRegistrationType", "GST Registration Type", "vendor", "gstRegistrationType", "gstType", 60, { tally: ["$GSTRegistrationType"], naBlank: true }),
  f("panNo", "PAN", "vendor", "panNo", "text", 20, { format: "pan", tally: ["$IncomeTaxNumber"] }),
  f("tinNo", "TIN", "vendor", "tinNo", "text", 40, { tally: ["$VATTINNumber"] }),
  f("msmeNo", "MSME No", "vendor", "msmeNo", "text", 40),
  f("state", "State", "vendor", "state", "state", 120, { tally: ["$PriorStateName", "$OldLedStateName", "$StateName"], naBlank: true }),
  f("creditDays", "Credit Days", "vendor", "creditPeriodDays", "int", 10, { tally: ["$BillCreditPeriod"] }),
  f("paymentTerms", "Payment Terms", "vendor", "paymentTerms", "text", 120),
  f("tallyGroup", "Tally Group", "vendor", "tallyGroup", "text", 120, { tally: ["$Parent"] }),
  f("mailingName", "Mailing Name", "vendor", "mailingName", "text", 300, { tally: ["$OldMailingName"] }),
  f("alias", "Alias", "vendor", "alias", "text", 200, { tally: ["$_FirstAlias"] }),
  f("notes", "Notes", "vendor", "notes", "text", 4000, { tally: ["$Narration"] }),
  f("website", "Website", "vendor", "website", "text", 300, { tally: ["$Website"] }),
  f("isActive", "Status", "vendor", "isActive", "bool", 10),
  /* The primary contact (marked primary, else the first). */
  f("contactName", "Contact Name", "contact", "name", "text", 200, { tally: ["$LedgerContact"] }),
  f("mobile", "Mobile", "contact", "mobile", "text", 100, { tally: ["$LedgerMobile"] }),
  f("phone", "Phone", "contact", "phone", "text", 100, { tally: ["$LedgerPhone"] }),
  f("fax", "Fax", "contact", "fax", "text", 100, { tally: ["$LedgerFax"] }),
  f("email", "Email", "contact", "email", "text", 200, { format: "email", tally: ["$EMail"] }),
  f("emailCc", "Email CC", "contact", "emailCc", "text", 500, { format: "emails", tally: ["$EmailCC"] }),
  /* The primary address (marked primary, else the first). */
  f("line1", "Address Line 1", "address", "line1", "text", 300, { tally: ["$_Address1"] }),
  f("line2", "Address Line 2", "address", "line2", "text", 300, { tally: ["$_Address2"] }),
  f("line3", "Address Line 3", "address", "line3", "text", 300, { tally: ["$_Address3"] }),
  f("line4", "Address Line 4", "address", "line4", "text", 300, { tally: ["$_Address4"] }),
  f("line5", "Address Line 5", "address", "line5", "text", 300, { tally: ["$_Address5"] }),
  f("city", "City", "address", "city", "text", 120),
  f("pinCode", "Pin Code", "address", "pinCode", "text", 20, { format: "pin", tally: ["$OldPINCode"] }),
  f("country", "Country", "address", "country", "text", 80, { tally: ["$CountryofResidence", "$OldCountryName"] }),
  /* The primary bank account (marked primary, else the first). */
  f("accountName", "Bank Account Name", "bank", "accountName", "text", 200, { tally: ["$_FavouringName"] }),
  f("bankName", "Bank Name", "bank", "bankName", "text", 120, { tally: ["$_PartyBank"] }),
  f("accountNo", "Account No", "bank", "accountNo", "text", 40, { tally: ["$_AccountNumber"] }),
  f("ifsc", "IFSC", "bank", "ifsc", "text", 20, { format: "ifsc", tally: ["$_PartyBankCode"] }),
];

export const VENDOR_FIELD: ReadonlyMap<string, VendorField> = new Map(VENDOR_FIELDS.map((x) => [x.key, x]));

/** Every Tally heading a main field is read from. None of them is ever kept among the other Tally fields. */
export const MAIN_TALLY_HEADINGS: ReadonlySet<string> = new Set(VENDOR_FIELDS.flatMap((x) => x.tally ?? []));

/** Which main field a Tally heading belongs to. */
export const FIELD_BY_HEADING: ReadonlyMap<string, VendorField> = new Map(VENDOR_FIELDS.flatMap((x) => (x.tally ?? []).map((h) => [h, x] as const)));

/** The fields of one record kind, for the dialogs that edit contacts, addresses and bank accounts one by one. */
export const fieldsOf = (target: VendorTarget): VendorField[] => VENDOR_FIELDS.filter((x) => x.target === target);

/** The records a vendor has several of. */
export type VendorChildKind = "contact" | "address" | "bank";

/** The one field each of those has that is not a main field of the vendor. */
export const CHILD_EXTRA: Readonly<Record<VendorChildKind, VendorField>> = {
  contact: { key: "designation", label: "Designation", target: "contact", column: "designation", kind: "text", max: 120 },
  address: { key: "label", label: "Label", target: "address", column: "label", kind: "text", max: 80 },
  bank: { key: "branch", label: "Branch", target: "bank", column: "branch", kind: "text", max: 120 },
};

/** Every field of one contact, address or bank account, as its own dialog edits it. */
export const childFieldList = (kind: VendorChildKind): VendorField[] => [...fieldsOf(kind), CHILD_EXTRA[kind]];

/** A key that edits one of the other Tally fields: "tally:" + its heading. */
export const TALLY_KEY_PREFIX = "tally:";
export const tallyKey = (heading: string) => `${TALLY_KEY_PREFIX}${heading}`;
export const headingOfKey = (key: string): string | null => (key.startsWith(TALLY_KEY_PREFIX) ? key.slice(TALLY_KEY_PREFIX.length) : null);
/** The longest text one of the other Tally fields takes. */
export const MAX_TALLY_VALUE = 4000;

/** GST registration types that have no GSTIN to give. */
export function gstinNotExpected(type: string | null | undefined): boolean {
  const t = (type ?? "").trim().toLowerCase();
  return t === "consumer" || t === "unregistered";
}

export const DEFAULT_GST_TYPES: readonly string[] = ["Regular", "Composition", "Unregistered", "SEZ", "Overseas", "UIN", "Deemed Export", "Consumer"];

/* ── values ──────────────────────────────────────────────────────────────── */

export type VendorValue = string | number | boolean | null;
export type VendorInput = string | number | boolean | null | undefined;

export const MAX_CREDIT_DAYS = 99_999;
export const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PIN_RE = /^[0-9]{6}$/;

const text = (raw: VendorInput) => (raw === null || raw === undefined ? "" : String(raw)).replace(/\s+/g, " ").trim();
const isIndia = (country: string | null | undefined) => {
  const c = (country ?? "").trim().toLowerCase();
  return c === "" || c === "india";
};

/** The state list's spelling of a state, or null. "Daman & Diu" and "Dadra & Nagar Haveli and Daman & Diu" are both the merged UT. */
const stateKey = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "");
const STATE_BY_KEY = new Map<string, string>(GST_STATES.map((s) => [stateKey(s), s]));
const STATE_ALIASES: Record<string, string> = {
  damananddiu: "Dadra and Nagar Haveli and Daman and Diu",
  dadraandnagarhaveli: "Dadra and Nagar Haveli and Daman and Diu",
  dadranagarhaveli: "Dadra and Nagar Haveli and Daman and Diu",
  orissa: "Odisha",
  pondicherry: "Puducherry",
  uttaranchal: "Uttarakhand",
  newdelhi: "Delhi",
  nctofdelhi: "Delhi",
  jammukashmir: "Jammu and Kashmir",
  andamannicobarislands: "Andaman and Nicobar Islands",
  andamanandnicobar: "Andaman and Nicobar Islands",
};
export function matchState(raw: string | null | undefined): string | null {
  const k = stateKey(raw ?? "");
  if (!k) return null;
  return STATE_BY_KEY.get(k) ?? STATE_ALIASES[k] ?? null;
}

/** The GST type list's spelling of a type, or null. */
export function matchGstType(raw: string | null | undefined, types: readonly string[]): string | null {
  const k = (raw ?? "").trim().toLowerCase();
  if (!k) return null;
  return types.find((t) => t.toLowerCase() === k) ?? null;
}

/** "30 Days", "30 days", "30" → 30. Anything else → null. */
export function parseCreditDays(raw: string | null | undefined): number | null {
  const m = /^(\d{1,6})\s*(days?)?$/i.exec(text(raw));
  return m ? Number(m[1]) : null;
}
/** Credit days as Tally writes them. */
export const creditDaysText = (n: number | null): string => (n === null ? "" : `${n} Days`);

/** The separate email addresses in a cell. */
export const splitEmails = (raw: string): string[] =>
  raw
    .split(/[\s,;/]+/)
    .map((x) => x.replace(/^[<(["']+|[>)\]"'.]+$/g, ""))
    .filter(Boolean);

/**
 * The value in the form it is compared and saved in — no checks, so a base or a saved value that would not pass today
 * still compares fairly.
 */
export function canonicalValue(field: VendorField, raw: VendorInput): VendorValue {
  switch (field.kind) {
    case "bool":
      return raw === true || raw === "true" || raw === "Yes" || raw === "Active";
    case "int": {
      if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw) : null;
      const t = text(raw).replace(/,/g, "");
      if (t === "") return null;
      const days = parseCreditDays(t);
      if (days !== null) return days;
      const n = Number(t);
      return Number.isFinite(n) ? Math.round(n) : t;
    }
    default: {
      let t = text(raw);
      if (field.format === "gstin" || field.format === "pan" || field.format === "ifsc") t = t.replace(/\s+/g, "").toUpperCase();
      if (field.format === "pin" && PIN_RE.test(t.replace(/\s+/g, ""))) t = t.replace(/\s+/g, "");
      return t === "" ? null : t;
    }
  }
}

/** Why this value cannot be saved, or null. Blank always passes, except Vendor name. */
export function checkVendorValue(field: VendorField, value: VendorValue, ctx: { country?: string | null; gstTypes?: readonly string[] } = {}): string | null {
  if (field.kind === "name") {
    if (!value || (typeof value === "string" && !value.trim())) return "Vendor name is required.";
  }
  if (value === null || typeof value === "boolean") return null;
  if (field.kind === "int") {
    if (typeof value !== "number" || value < 0) return `${field.label} must be a whole number, 0 or more.`;
    return value > MAX_CREDIT_DAYS ? `${field.label} is too large.` : null;
  }
  const v = String(value);
  if (v.length > field.max) return `${field.label} must be ${field.max} characters or fewer.`;
  if (field.kind === "state" && !GST_STATES.includes(v)) return "Pick a state from the list.";
  if (field.kind === "gstType" && ctx.gstTypes && ctx.gstTypes.length > 0 && !ctx.gstTypes.includes(v)) return "Pick a GST registration type from the list.";
  switch (field.format) {
    case "gstin":
      return isPlausibleGstin(v) ? null : "A GSTIN is 15 characters, like 24AAAAA0000A1Z5.";
    case "pan":
      return PAN_RE.test(v) ? null : "A PAN is 5 letters, 4 digits, 1 letter, like AAAAA0000A.";
    case "email":
      return EMAIL_RE.test(v) ? null : "That email address does not look right.";
    case "emails":
      return splitEmails(v).every((e) => EMAIL_RE.test(e)) ? null : "Write email addresses separated by commas.";
    case "pin":
      return isIndia(ctx.country) && !PIN_RE.test(v) ? "A pin code is 6 digits." : null;
    case "ifsc":
      return IFSC_RE.test(v) ? null : "An IFSC is 11 characters, like HDFC0001234.";
  }
  return null;
}

export function sameValue(a: VendorValue, b: VendorValue): boolean {
  return a === b;
}

/** A value as a person reads it, for conflict messages. */
export function showValue(value: VendorValue): string {
  if (value === null || value === "") return "blank";
  if (typeof value === "boolean") return value ? "Active" : "Inactive";
  return String(value);
}

/** A bank account number with all but its last four characters hidden. */
export function maskAccountNo(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  return t.length <= 4 ? "••••" : `${"•".repeat(Math.min(8, t.length - 4))}${t.slice(-4)}`;
}
