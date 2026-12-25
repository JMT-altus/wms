import "server-only";

/**
 * Saved customers as bulk-import template rows — "Download data in template
 * format" on the Customer Master.
 *
 * One row per customer, in the template's 52 columns: the customer's own
 * fields, then its primary contact (the one marked primary, else the oldest),
 * its primary address (the oldest) and its primary bank account (the one
 * marked primary, else the oldest). The file can be corrected and uploaded
 * again: names match, so its rows come back as "already saved", to Skip or to
 * Fill blank fields only.
 *
 * Read-only.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerAddresses,
  customerBankAccounts,
  customerContacts,
  customerMasters,
  customerProductMap,
  departments,
  designations,
  employees,
  products,
} from "@/db/schema";
import {
  CLIENT_ADDRESS_TYPE_LABELS,
  CLIENT_CONTACT_TYPE_LABELS,
  type ClientAddressType,
  type ClientContactType,
} from "@/db/enums";
import type { SheetRow } from "@/lib/forms/client-bulk-columns";
import { pickPrimary } from "@/lib/forms/client-import-fill";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows read per query, so a 5,000-id request never builds one enormous IN list. */
const CHUNK = 1000;

const yesNo = (v: boolean) => (v ? "Yes" : "No");
const list = (v: readonly string[] | null | undefined) => (v ?? []).join(", ");

function group<T extends { key: string }>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(r.key, [...(m.get(r.key) ?? []), r]);
  return m;
}

/**
 * The customers with these ids, as template rows, in the order the ids came
 * in (the order the screen showed them). Ids that are not complete Customer
 * Master records — a draft, a recycled record, one deleted meanwhile — are
 * left out.
 */
export async function listClientTemplateRows(ids: readonly string[]): Promise<SheetRow[]> {
  const wanted = [...new Set(ids.filter((id) => UUID_RE.test(id)))];
  if (wanted.length === 0) return [];

  const out = new Map<string, SheetRow>();
  for (let i = 0; i < wanted.length; i += CHUNK) {
    const chunk = wanted.slice(i, i + CHUNK);
    const [customers, contacts, addresses, banks, links, reps, roles, teams] = await Promise.all([
      db.select().from(customerMasters).where(inArray(customerMasters.id, chunk)),
      db
        .select({
          key: customerContacts.customerMasterId,
          isPrimary: customerContacts.isPrimary,
          createdAt: customerContacts.createdAt,
          sortOrder: customerContacts.sortOrder,
          contactType: customerContacts.contactType,
          firstName: customerContacts.firstName,
          lastName: customerContacts.lastName,
          contactNo: customerContacts.contactNo,
          email: customerContacts.email,
          designationId: customerContacts.designationId,
          departmentId: customerContacts.departmentId,
          notes: customerContacts.notes,
        })
        .from(customerContacts)
        .where(inArray(customerContacts.customerMasterId, chunk)),
      db
        .select({
          key: customerAddresses.customerMasterId,
          createdAt: customerAddresses.createdAt,
          sortOrder: customerAddresses.sortOrder,
          addressType: customerAddresses.addressType,
          line1: customerAddresses.line1,
          line2: customerAddresses.line2,
          line3: customerAddresses.line3,
          line4: customerAddresses.line4,
          city: customerAddresses.city,
          state: customerAddresses.state,
          country: customerAddresses.country,
          pinCode: customerAddresses.pinCode,
          email: customerAddresses.email,
        })
        .from(customerAddresses)
        .where(inArray(customerAddresses.customerMasterId, chunk)),
      db
        .select({
          key: customerBankAccounts.customerMasterId,
          isPrimary: customerBankAccounts.isPrimary,
          createdAt: customerBankAccounts.createdAt,
          sortOrder: customerBankAccounts.sortOrder,
          accountName: customerBankAccounts.accountName,
          bankName: customerBankAccounts.bankName,
          accountNo: customerBankAccounts.accountNo,
          ifscSwift: customerBankAccounts.ifscSwift,
          branch: customerBankAccounts.branch,
          accountType: customerBankAccounts.accountType,
        })
        .from(customerBankAccounts)
        .where(inArray(customerBankAccounts.customerMasterId, chunk)),
      db
        .select({ key: customerProductMap.customerId, name: products.name })
        .from(customerProductMap)
        .innerJoin(products, eq(products.id, customerProductMap.productId))
        .where(inArray(customerProductMap.customerId, chunk))
        .orderBy(asc(products.name)),
      db.select({ id: employees.id, name: employees.name }).from(employees),
      db.select({ id: designations.id, name: designations.name }).from(designations),
      db.select({ id: departments.id, name: departments.name }).from(departments),
    ]);

    const repName = new Map(reps.map((r) => [r.id, r.name]));
    const roleName = new Map(roles.map((r) => [r.id, r.name]));
    const teamName = new Map(teams.map((r) => [r.id, r.name]));
    const contactsBy = group(contacts);
    const addressesBy = group(addresses);
    const banksBy = group(banks);
    const productsBy = group(links);

    for (const c of customers) {
      if (c.kycStage !== "complete") continue;
      const contact = pickPrimary(contactsBy.get(c.id) ?? []);
      const address = pickPrimary(addressesBy.get(c.id) ?? []);
      const bank = pickPrimary(banksBy.get(c.id) ?? []);
      const row: SheetRow = {
        name: c.name,
        gstin: c.gstin ?? "",
        reference: c.referenceBy ?? "",
        salesRep: c.salesRepId ? (repName.get(c.salesRepId) ?? "") : "",
        grade: c.volumeClass ?? "",
        tags: list(c.tags),
        customerTypes: list(c.customerTypes),
        industryTypes: list(c.industryTypes),
        products: list((productsBy.get(c.id) ?? []).map((p) => p.name)),
        panNo: c.panNo ?? "",
        msmeUdyamNo: c.msmeUdyamNo ?? "",
        gstRegistrationType: c.gstRegistrationType ?? "",
        state: c.state ?? "",
        tinNumber: c.tinNumber ?? "",
        testCertificateNeeded: yesNo(c.testCertificateNeeded),
        website: c.website ?? "",
        tcsApplicable: yesNo(c.tcsApplicable),
        paymentTerms: c.paymentTerms ?? "",
        freightCharges: c.freightCharges ?? "",
        creditDays: c.creditPeriodDays === null ? "" : String(c.creditPeriodDays),
        creditLimit: c.creditLimit === null ? "" : String(Number(c.creditLimit)),
        transporter: c.transporter ?? "",
        quantityDeviation: c.quantityDeviation ?? "",
        otherReferences: c.otherReferences ?? "",
        notes: c.notes ?? "",
        exportClient: c.exportClient ?? "",
        iecNumber: c.iecNumber ?? "",
        currency: c.currency ?? "",
        country: c.country ?? "",
        focusedView: yesNo(c.focusedView),
        isActive: c.isActive ? "Active" : "Inactive",
      };
      if (contact) {
        Object.assign(row, {
          contactType: CLIENT_CONTACT_TYPE_LABELS[contact.contactType as ClientContactType] ?? "",
          contactFirstName: contact.firstName ?? "",
          contactLastName: contact.lastName ?? "",
          contactNo: contact.contactNo ?? "",
          contactEmail: contact.email ?? "",
          contactDesignation: contact.designationId ? (roleName.get(contact.designationId) ?? "") : "",
          contactDepartment: contact.departmentId ? (teamName.get(contact.departmentId) ?? "") : "",
          contactNotes: contact.notes ?? "",
        });
      }
      if (address) {
        Object.assign(row, {
          addressType: CLIENT_ADDRESS_TYPE_LABELS[address.addressType as ClientAddressType] ?? "",
          // The template's one Street Address column: the stored lines, joined.
          addressStreet: [address.line1, address.line2, address.line3, address.line4]
            .filter((l) => l && l.trim())
            .join(", "),
          addressCity: address.city ?? "",
          addressState: address.state ?? "",
          addressCountry: address.country ?? "",
          addressPinCode: address.pinCode ?? "",
          addressEmail: address.email ?? "",
        });
      }
      if (bank) {
        Object.assign(row, {
          bankAccountName: bank.accountName ?? "",
          bankName: bank.bankName ?? "",
          bankAccountNo: bank.accountNo ?? "",
          bankIfscSwift: bank.ifscSwift ?? "",
          bankBranch: bank.branch ?? "",
          bankAccountType: bank.accountType ?? "",
        });
      }
      out.set(c.id, row);
    }
  }

  return wanted.map((id) => out.get(id)).filter((r): r is SheetRow => Boolean(r));
}
