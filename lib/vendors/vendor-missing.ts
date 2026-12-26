/**
 * Which of the 14 tracked fields a vendor is missing — only these, never the other Tally fields:
 *
 *   GSTIN, PAN, GST Registration Type, State, Credit Days, Contact Name, Mobile or Phone, Email, Address, City,
 *   Pin Code, Bank Name, Account No, IFSC.
 *
 * GSTIN is not missing for a Consumer or Unregistered vendor (it has none to give); for the others a blank GSTIN reads
 * "GSTIN pending". Credit Days of 0 is a value, not a gap. Contact, address and bank fields are the primary ones.
 *
 * Computed from the row every time, so filling a field clears it at once. Pure: safe in the browser and on the server.
 */
import { gstinNotExpected } from "./vendor-fields";

export const VENDOR_MISSING_FIELDS = [
  { key: "gstin", label: "GSTIN pending" },
  { key: "panNo", label: "PAN" },
  { key: "gstRegistrationType", label: "GST Registration Type" },
  { key: "state", label: "State" },
  { key: "creditDays", label: "Credit Days" },
  { key: "contactName", label: "Contact Name" },
  { key: "mobileOrPhone", label: "Mobile or Phone" },
  { key: "email", label: "Email" },
  { key: "address", label: "Address" },
  { key: "city", label: "City" },
  { key: "pinCode", label: "Pin Code" },
  { key: "bankName", label: "Bank Name" },
  { key: "accountNo", label: "Account No" },
  { key: "ifsc", label: "IFSC" },
] as const;

export type VendorMissingKey = (typeof VENDOR_MISSING_FIELDS)[number]["key"];

export const VENDOR_MISSING_LABEL: Record<VendorMissingKey, string> = Object.fromEntries(VENDOR_MISSING_FIELDS.map((f) => [f.key, f.label])) as Record<VendorMissingKey, string>;

/** The fields read — a structural slice of a vendor row. */
export interface VendorMissingInput {
  gstin: string | null;
  panNo: string | null;
  gstRegistrationType: string | null;
  state: string | null;
  creditDays: number | null;
  contactName: string | null;
  mobile: string | null;
  phone: string | null;
  email: string | null;
  line1: string | null;
  line2: string | null;
  line3: string | null;
  line4: string | null;
  line5: string | null;
  city: string | null;
  pinCode: string | null;
  bankName: string | null;
  accountNo: string | null;
  /** True when the account number is hidden from this viewer but saved. */
  accountNoHidden?: boolean;
  ifsc: string | null;
}

const blank = (v: string | null | undefined) => !v || !v.trim();

/** A blank GSTIN on a vendor that should have one. */
export const gstinPending = (r: Pick<VendorMissingInput, "gstin" | "gstRegistrationType">): boolean => blank(r.gstin) && !gstinNotExpected(r.gstRegistrationType);

export function isVendorMissing(r: VendorMissingInput, key: VendorMissingKey): boolean {
  switch (key) {
    case "gstin":
      return gstinPending(r);
    case "panNo":
      return blank(r.panNo);
    case "gstRegistrationType":
      return blank(r.gstRegistrationType);
    case "state":
      return blank(r.state);
    case "creditDays":
      return r.creditDays === null || r.creditDays === undefined;
    case "contactName":
      return blank(r.contactName);
    case "mobileOrPhone":
      return blank(r.mobile) && blank(r.phone);
    case "email":
      return blank(r.email);
    case "address":
      return [r.line1, r.line2, r.line3, r.line4, r.line5].every(blank);
    case "city":
      return blank(r.city);
    case "pinCode":
      return blank(r.pinCode);
    case "bankName":
      return blank(r.bankName);
    case "accountNo":
      return blank(r.accountNo) && !r.accountNoHidden;
    case "ifsc":
      return blank(r.ifsc);
  }
}

export function vendorMissingFields(r: VendorMissingInput): VendorMissingKey[] {
  return VENDOR_MISSING_FIELDS.filter((f) => isVendorMissing(r, f.key)).map((f) => f.key);
}
