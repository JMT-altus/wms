/**
 * Which of the twelve tracked fields a Customer Master record is missing.
 *
 *   GSTIN, PAN, GST Registration Type, State, Credit Days, Contact Name,
 *   Contact No, Contact Email, Street Address, City, Pin Code,
 *   Sales Co-ordinator.
 *
 * Contact and address fields are the primary contact's and the primary
 * address's (see ClientMasterRow). Two rules beyond "blank is missing":
 *   - GSTIN is not missing when GST Registration Type is Consumer or
 *     Unregistered — such a customer has none to give;
 *   - Credit Days of 0 is a value (cash / advance), not a gap.
 *
 * Computed from the row every time, so filling a field clears it at once.
 * Pure: no database, safe in the browser and on the server.
 */

export const MISSING_FIELDS = [
  { key: "gstin", label: "GSTIN" },
  { key: "panNo", label: "PAN" },
  { key: "gstRegistrationType", label: "GST Registration Type" },
  { key: "state", label: "State" },
  { key: "creditDays", label: "Credit Days" },
  { key: "contactName", label: "Contact Name" },
  { key: "contactNo", label: "Contact No" },
  { key: "contactEmail", label: "Contact Email" },
  { key: "addressStreet", label: "Street Address" },
  { key: "addressCity", label: "City" },
  { key: "addressPinCode", label: "Pin Code" },
  { key: "salesRep", label: "Sales Co-ordinator" },
] as const;

export type MissingKey = (typeof MISSING_FIELDS)[number]["key"];

export const MISSING_LABEL: Record<MissingKey, string> = Object.fromEntries(
  MISSING_FIELDS.map((f) => [f.key, f.label]),
) as Record<MissingKey, string>;

/** The fields read — a structural slice of ClientMasterRow. */
export interface MissingInput {
  gstin: string | null;
  panNo: string | null;
  gstRegistrationType: string | null;
  state: string | null;
  creditDays: number | null;
  contactFirstName: string | null;
  contactLastName: string | null;
  contactNo: string | null;
  contactEmail: string | null;
  addressStreet: string | null;
  addressMoreLines: string | null;
  addressCity: string | null;
  addressPinCode: string | null;
  salesRepId: string | null;
}

/** Consumer and Unregistered customers have no GSTIN to give. */
export function gstinNotExpected(gstRegistrationType: string | null | undefined): boolean {
  const t = (gstRegistrationType ?? "").trim().toLowerCase();
  return t === "consumer" || t === "unregistered";
}

const blank = (v: string | null | undefined) => !v || !v.trim();

export function isMissing(row: MissingInput, key: MissingKey): boolean {
  switch (key) {
    case "gstin":
      return blank(row.gstin) && !gstinNotExpected(row.gstRegistrationType);
    case "panNo":
      return blank(row.panNo);
    case "gstRegistrationType":
      return blank(row.gstRegistrationType);
    case "state":
      return blank(row.state);
    case "creditDays":
      return row.creditDays === null || row.creditDays === undefined;
    case "contactName":
      return blank(row.contactFirstName) && blank(row.contactLastName);
    case "contactNo":
      return blank(row.contactNo);
    case "contactEmail":
      return blank(row.contactEmail);
    case "addressStreet":
      return blank(row.addressStreet) && blank(row.addressMoreLines);
    case "addressCity":
      return blank(row.addressCity);
    case "addressPinCode":
      return blank(row.addressPinCode);
    case "salesRep":
      return blank(row.salesRepId);
  }
}

/** The tracked fields this record is missing, in the order above. */
export function missingFields(row: MissingInput): MissingKey[] {
  return MISSING_FIELDS.filter((f) => isMissing(row, f.key)).map((f) => f.key);
}
