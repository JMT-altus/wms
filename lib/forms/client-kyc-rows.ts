/**
 * A parsed KYC payload → the rows it writes: the `customer_masters` columns
 * the form owns, and its contacts, addresses, bank accounts and product links.
 *
 * Lifted out of the Client KYC server actions unchanged, so the form's save and
 * the bulk import build their rows with the same code: the form writes one
 * client at a time, and the import writes a few hundred in one INSERT per
 * table. Pure — no database here.
 */
import type { z } from "zod";
import { CLIENT_ADDRESS_TYPES, CLIENT_CONTACT_TYPES } from "@/db/enums";
import type { ClientKycSchema } from "@/lib/validators/client-kyc";

/** The parsed KYC payload, shared by the save, autosave and import paths. */
export type KycValues = z.infer<typeof ClientKycSchema>;

/**
 * Every `customer_masters` column the form owns.
 *
 * `code` and `createdById` are deliberately absent: they are set once, when
 * the row is first created, and must survive every later write. Re-issuing a
 * code on update would renumber a client mid-onboarding, and rewriting the
 * creator would hand authorship to whoever happened to finish the draft.
 */
export function kycColumnValues(v: KycValues, creditLimit: string | null) {
  // `customer_masters.city` is the denormalised one the Client Master and
  // Draft lists show. The KYC form has no City box of its own — cities belong
  // to addresses — so it was left null on every record the form created and
  // that column read as permanently empty. The billing address is the
  // client's own location, which is what the column has always meant.
  const billingCity =
    v.addresses.find((a) => a.addressType === "billing" && a.city)?.city ?? null;

  return {
    name: v.name,
    city: billingCity,
    salesRepId: v.salesRepId,
    // The form's "Grade" is this column under another name — see the
    // schema comment on ClientKycSchema.grade.
    volumeClass: v.grade,
    exportClient: v.exportClient,
    referenceBy: v.reference,
    // Both columns are NOT NULL booleans; the form sends the Yes/No
    // strings it shows. Only an explicit "Yes" is true - "No" and an
    // unanswered box are the same false, which is what NOT NULL forces
    // and what the bulk-upload workbook already assumes for TCS.
    testCertificateNeeded: v.testCertificateNeeded === "Yes",
    tcsApplicable: v.tcsApplicable === "Yes",
    customerTypes: v.customerTypes,
    industryTypes: v.industryTypes,
    tags: v.tags,
    gstin: v.gstin,
    state: v.state,
    website: v.website,
    gstRegistrationType: v.gstRegistrationType,
    panNo: v.panNo,
    tinNumber: v.tinNumber,
    msmeUdyamNo: v.msmeUdyamNo,
    iecNumber: v.iecNumber,
    currency: v.currency,
    country: v.country,
    creditLimit,
    creditPeriodDays: v.creditDays,
    paymentTerms: v.paymentTerms,
    freightCharges: v.freightCharges,
    transporter: v.transporter,
    quantityDeviation: v.quantityDeviation,
    otherReferences: v.otherReferences,
    notes: v.notes,
  };
}

/**
 * The contact rows for one client.
 *
 * Stored grouped the way the form shows them - Purchase, then Accounts, then
 * Other - regardless of the order the blocks were added in. `sortOrder` is
 * what every reader sorts by, so this is what makes the primary land on the
 * first Purchase contact rather than on whichever block the user happened to
 * fill first.
 */
export function kycContactRows(id: string, v: KycValues) {
  const ordered = v.contacts
    .map((c, i) => ({ c, i }))
    .sort(
      (a, b) =>
        CLIENT_CONTACT_TYPES.indexOf(a.c.contactType) -
          CLIENT_CONTACT_TYPES.indexOf(b.c.contactType) || a.i - b.i,
    )
    .map(({ c }) => c);

  return ordered.map((c, i) => ({
    customerMasterId: id,
    contactType: c.contactType,
    firstName: c.firstName,
    lastName: c.lastName,
    contactNo: c.contactNo,
    email: c.email,
    designationId: c.designationId,
    departmentId: c.departmentId,
    notes: c.notes,
    isPrimary: i === 0,
    sortOrder: i,
  }));
}

/**
 * The address rows for one client. Same grouping rule as the contacts:
 * stored Billing, then Delivery, then Invoice Mailing, whatever order the
 * blocks were added in. Readers sort on `sort_order`, so this is what makes
 * "the client's address" resolve to the billing one.
 */
export function kycAddressRows(id: string, v: KycValues) {
  const ordered = v.addresses
    .map((a, i) => ({ a, i }))
    .sort(
      (x, y) =>
        CLIENT_ADDRESS_TYPES.indexOf(x.a.addressType) -
          CLIENT_ADDRESS_TYPES.indexOf(y.a.addressType) || x.i - y.i,
    )
    .map(({ a }) => a);

  return ordered.map((a, i) => ({
    customerMasterId: id,
    addressType: a.addressType,
    line1: a.line1,
    line2: a.line2,
    line3: a.line3,
    line4: a.line4,
    city: a.city,
    state: a.state,
    country: a.country,
    pinCode: a.pinCode,
    email: a.email,
    sortOrder: i,
  }));
}

/**
 * The bank account rows for one client. Only one row may carry isPrimary — if
 * the client sent more than one (shouldn't happen given the UI, but don't
 * trust it), keep the first marked one and drop the rest to plain.
 */
export function kycBankRows(id: string, v: KycValues) {
  let primaryTaken = false;
  return v.bankAccounts.map((b, i) => {
    const isPrimary = b.isPrimary && !primaryTaken;
    if (isPrimary) primaryTaken = true;
    return {
      customerMasterId: id,
      accountName: b.accountName,
      bankName: b.bankName,
      accountNo: b.accountNo,
      ifscSwift: b.ifscSwift,
      branch: b.branch,
      accountType: b.accountType,
      isPrimary,
      sortOrder: i,
    };
  });
}

/** The product links for one client. */
export function kycProductRows(id: string, v: KycValues) {
  return v.productIds.map((productId) => ({ customerId: id, productId }));
}
