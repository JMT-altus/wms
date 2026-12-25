import { describe, expect, it } from "vitest";
import { MISSING_FIELDS, gstinNotExpected, missingFields, type MissingInput } from "@/lib/masters/customer-missing";

// Made-up records only.
const full: MissingInput = {
  gstin: "24AAAAA0000A1Z5", panNo: "AAAAA0000A", gstRegistrationType: "Regular", state: "Gujarat", creditDays: 30,
  contactFirstName: "Ravi", contactLastName: null, contactNo: "9000000000", contactEmail: "ravi@example.test",
  addressStreet: "1 Test Road", addressMoreLines: null, addressCity: "Surat", addressPinCode: "395001", salesRepId: "rep-1",
};
const empty: MissingInput = {
  gstin: null, panNo: null, gstRegistrationType: null, state: null, creditDays: null, contactFirstName: null, contactLastName: null,
  contactNo: null, contactEmail: null, addressStreet: null, addressMoreLines: null, addressCity: null, addressPinCode: null, salesRepId: null,
};

describe("missingFields", () => {
  it("tracks exactly the twelve fields, in order", () => {
    expect(MISSING_FIELDS.map((f) => f.label)).toEqual([
      "GSTIN", "PAN", "GST Registration Type", "State", "Credit Days", "Contact Name", "Contact No", "Contact Email",
      "Street Address", "City", "Pin Code", "Sales Co-ordinator",
    ]);
    expect(missingFields(full)).toEqual([]);
    expect(missingFields(empty)).toEqual(MISSING_FIELDS.map((f) => f.key));
  });

  it("GSTIN is not missing for a Consumer or Unregistered customer", () => {
    for (const t of ["Consumer", "unregistered", " CONSUMER "]) {
      expect(gstinNotExpected(t), t).toBe(true);
      expect(missingFields({ ...full, gstin: null, gstRegistrationType: t })).toEqual([]);
    }
    expect(missingFields({ ...full, gstin: "  ", gstRegistrationType: "Regular" })).toEqual(["gstin"]);
    expect(missingFields({ ...full, gstin: null, gstRegistrationType: null })).toEqual(["gstin", "gstRegistrationType"]);
  });

  it("0 credit days counts as filled; blank text does not", () => {
    expect(missingFields({ ...full, creditDays: 0 })).toEqual([]);
    expect(missingFields({ ...full, creditDays: null })).toEqual(["creditDays"]);
    expect(missingFields({ ...full, state: "   " })).toEqual(["state"]);
  });

  it("a contact name is either part; a street is any of the address lines", () => {
    expect(missingFields({ ...full, contactFirstName: null, contactLastName: "Madeup" })).toEqual([]);
    expect(missingFields({ ...full, contactFirstName: null })).toEqual(["contactName"]);
    expect(missingFields({ ...full, addressStreet: null, addressMoreLines: "Second line" })).toEqual([]);
  });
});
