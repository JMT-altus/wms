/**
 * One Customer Master field, edited on its own — the rules every screen that
 * edits a customer shares (Table cells, the Edit dialog, the Grid, the Credit
 * Limit sheet) and the server re-applies.
 *
 *   - Only the fields that changed are sent, each with the value the screen
 *     last saw (its "base"). The server compares that with what is saved now,
 *     so an edit never silently replaces someone else's newer one.
 *   - Any field but Company can be saved blank.
 *   - A format is checked only when a value is entered: GSTIN, PAN, a 6-digit
 *     pin code (unless the address's country is set and is not India), an
 *     email, credit days and credit limit of 0 or more.
 *
 * Values travel as the edit dialog holds them: strings and booleans, lists as
 * comma-separated text. Pure: no database, safe in the browser and on the
 * server.
 */
import { isPlausibleGstin } from "./gstin";

export type EditTarget = "customer" | "contact" | "address";
type EditKind = "name" | "text" | "list" | "bool" | "int" | "money" | "grade" | "uuid";

export interface CustomerEditField {
  key: string;
  label: string;
  target: EditTarget;
  kind: EditKind;
  /** Characters, or for a list each item's. */
  max?: number;
  format?: "gstin" | "pan" | "email" | "pin";
}

const f = (
  key: string,
  label: string,
  kind: EditKind,
  max?: number,
  extra: Partial<CustomerEditField> = {},
): CustomerEditField => ({ key, label, kind, max, target: "customer", ...extra });

export const CUSTOMER_EDIT_FIELDS: readonly CustomerEditField[] = [
  f("name", "Company", "name", 200),
  f("gstin", "GSTIN", "text", 20, { format: "gstin" }),
  f("reference", "Reference", "text", 200),
  f("salesRepId", "Sales Co-ordinator", "uuid"),
  f("grade", "Grade", "grade"),
  f("customerTypes", "Customer Type", "list", 80),
  f("industryTypes", "Industry Type", "list", 80),
  f("tags", "Tags", "list", 30),
  f("panNo", "PAN", "text", 20, { format: "pan" }),
  f("msmeUdyamNo", "MSME / Udyam No", "text", 40),
  f("gstRegistrationType", "GST Registration Type", "text", 60),
  f("state", "State", "text", 120),
  f("tinNumber", "TIN No", "text", 40),
  f("testCertificateNeeded", "Test Certificate Needed", "bool"),
  f("website", "Website", "text", 200),
  f("tcsApplicable", "TCS Applicable", "bool"),
  f("paymentTerms", "Payment Terms", "text", 120),
  f("freightCharges", "Freight Charges", "text", 120),
  f("creditDays", "Credit Days", "int"),
  f("creditLimit", "Credit Limit", "money"),
  f("transporter", "Transporter", "text", 160),
  f("quantityDeviation", "Quantity Deviation", "text", 60),
  f("otherReferences", "Other References", "text", 400),
  f("notes", "Client Notes", "text", 2000),
  f("exportClient", "Export", "text", 20),
  f("iecNumber", "IEC Code", "text", 40),
  f("currency", "Currency", "text", 20),
  f("country", "Country", "text", 80),
  f("isActive", "Status", "bool"),
  f("focusedView", "Focused View", "bool"),
  /* The primary contact (marked primary, else the oldest). */
  f("contactFirstName", "Contact First Name", "text", 80, { target: "contact" }),
  f("contactLastName", "Contact Last Name", "text", 80, { target: "contact" }),
  f("contactNo", "Contact No", "text", 40, { target: "contact" }),
  f("contactEmail", "Contact Email", "text", 200, { target: "contact", format: "email" }),
  /* The primary address (the oldest). Street is its first line. */
  f("addressStreet", "Street Address", "text", 200, { target: "address" }),
  f("addressCity", "City", "text", 120, { target: "address" }),
  f("addressPinCode", "Pin Code", "text", 20, { target: "address", format: "pin" }),
];

export const EDIT_FIELD: ReadonlyMap<string, CustomerEditField> = new Map(
  CUSTOMER_EDIT_FIELDS.map((x) => [x.key, x]),
);

/** A value as the screens send it. */
export type EditInput = string | boolean | number | null | undefined;
/** A value as it is compared and saved. */
export type EditValue = string | boolean | number | string[] | null;

export const MAX_CREDIT_DAYS = 99_999;
export const MAX_CREDIT_LIMIT = 999_999_999_999.99;
const GRADES = new Set(["A", "B", "C"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const text = (raw: EditInput) => (raw === null || raw === undefined ? "" : String(raw)).trim();
const isIndia = (country: string | null | undefined) => {
  const c = (country ?? "").trim().toLowerCase();
  return c === "" || c === "india";
};

/**
 * The value in the form it is compared and saved in — no checks, so a base
 * or a saved value that would not pass today still compares fairly.
 */
export function canonical(field: CustomerEditField, raw: EditInput | string[]): EditValue {
  if (Array.isArray(raw)) return raw.map((x) => x.trim()).filter(Boolean);
  switch (field.kind) {
    case "bool":
      return raw === true || raw === "true" || raw === "Yes" || raw === "Active";
    case "list":
      return text(raw).split(",").map((x) => x.trim()).filter(Boolean);
    case "int":
    case "money": {
      const t = text(raw).replace(/,/g, "");
      if (t === "") return null;
      const n = Number(t);
      if (!Number.isFinite(n)) return t;
      return field.kind === "int" ? Math.round(n) : Math.round(n * 100) / 100;
    }
    default: {
      let t = text(raw);
      if (field.format === "gstin" || field.format === "pan") t = t.replace(/\s+/g, "").toUpperCase();
      if (field.format === "pin" && /^[0-9]{6}$/.test(t.replace(/\s+/g, ""))) t = t.replace(/\s+/g, "");
      if (field.kind === "grade") t = t.toUpperCase();
      return t === "" ? null : t;
    }
  }
}

/** Why this value cannot be saved, or null. Blank always passes, except Company. */
export function checkValue(
  field: CustomerEditField,
  value: EditValue,
  ctx: { addressCountry?: string | null } = {},
): string | null {
  if (field.kind === "name") {
    if (!value) return "Company is required.";
  }
  if (value === null || value === false || value === true) return null;
  if (Array.isArray(value)) {
    if (value.length > 20) return `${field.label} takes at most 20 values.`;
    const long = value.find((v) => field.max && v.length > field.max);
    return long ? `${field.label}: "${long}" is longer than ${field.max} characters.` : null;
  }
  if (field.kind === "int") {
    if (typeof value !== "number" || value < 0) return "Credit days must be a whole number, 0 or more.";
    return value > MAX_CREDIT_DAYS ? "Credit days is too large." : null;
  }
  if (field.kind === "money") {
    if (typeof value !== "number" || value < 0) return "Credit limit must be a number, 0 or more.";
    return value > MAX_CREDIT_LIMIT ? "Credit limit is too large." : null;
  }
  const v = String(value);
  if (field.max && v.length > field.max) return `${field.label} must be ${field.max} characters or fewer.`;
  if (field.kind === "grade" && !GRADES.has(v)) return "Grade is A, B or C.";
  if (field.kind === "uuid" && !UUID_RE.test(v)) return `Pick ${field.label} from the list.`;
  switch (field.format) {
    case "gstin":
      return isPlausibleGstin(v) ? null : "A GSTIN is 15 characters, like 24AAAAA0000A1Z5.";
    case "pan":
      return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? null : "A PAN is 5 letters, 4 digits, 1 letter, like AAAAA0000A.";
    case "email":
      return EMAIL_RE.test(v) ? null : "That email address does not look right.";
    case "pin":
      return isIndia(ctx.addressCountry) && !/^[0-9]{6}$/.test(v) ? "A pin code is 6 digits." : null;
  }
  return null;
}

export function sameValue(a: EditValue, b: EditValue): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = Array.isArray(a) ? a : [];
    const y = Array.isArray(b) ? b : [];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return a === b;
}

/** A value as a person reads it, for conflict messages. */
export function showValue(value: EditValue): string {
  if (value === null || (Array.isArray(value) && value.length === 0)) return "blank";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}
