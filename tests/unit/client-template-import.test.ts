import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The Customer Master bulk-upload template, end to end, with invented data and NO database: the downloaded workbook is
// filled in, read back exactly the way Bulk Import → Upload file reads it (SheetJS → CSV → the shared parser → the
// heading match), checked by the sheet's own cell rules, then handed to the real `bulkImportClients` server action.
// `@/lib/db` is an in-memory stand-in that only records what the action would write — nothing is saved anywhere.
const h = vi.hoisted(() => ({
  existing: [] as { name: string }[],
  inserts: [] as { table: unknown; values: unknown }[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (f: unknown) => f, updateTag: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/auth/current", () => ({ getCurrentEmployee: async () => ({ id: "00000000-0000-4000-8000-0000000000aa", name: "Tester", isActive: true, isAdmin: true }) }));
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => m === "forms" }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn(), DOCUMENTS_BUCKET: "documents" }));
vi.mock("@/lib/gst", () => ({ lookupGstin: vi.fn() }));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ nextCustomerCodes: async (n: number) => Array.from({ length: n }, (_, i) => String(90001 + i)) }));
vi.mock("@/lib/queries/client-bulk-options", () => ({ listClientBulkOptions: async () => ctx }));
vi.mock("@/lib/db", () => {
  const tx = {
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        h.inserts.push({ table, values });
        return Object.assign(Promise.resolve(undefined), { returning: async () => [{ id: `new-${h.inserts.length}` }] });
      },
    }),
    delete: () => ({ where: async () => undefined }),
  };
  return {
    db: {
      select: () => ({ from: () => ({ where: async () => h.existing }) }),
      transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

import * as schema from "@/db/schema";
import { buildClientTemplateWorkbook, TEMPLATE_SHEET_NAME } from "@/lib/forms/client-template-workbook";
import { CLIENT_BULK_COLUMNS, COLUMN_BY_KEY, mapUploadedSheet, validateCell, type ClientBulkOptions, type SheetRow } from "@/lib/forms/client-bulk-columns";
import { parseDelimited } from "@/lib/masters/bulk-parse";
import type { ClientBulkRosters } from "@/lib/queries/client-bulk-options";
import { bulkImportClients } from "@/app/(forms-module)/forms/client-kyc/actions";

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const options: ClientBulkOptions = {
  salesPeople: ["Mihir Veera"], products: ["Flat Bar 40"], customerTypes: ["OEM"], industryTypes: ["Automotive"], gstRegistrationTypes: ["Regular"],
  states: ["Gujarat"], countries: ["India"], currencies: ["USD"], paymentTerms: ["100% Advance"], freightCharges: ["To Pay"], transporters: ["VRL"],
  quantityDeviations: ["+/- 5%"], designations: ["Purchase Manager"], departments: ["Purchase"], contactTypes: [], addressTypes: [], grades: [], yesNo: [], activeStatus: [],
};
const ctx: ClientBulkRosters = {
  options,
  salesByName: new Map([["mihirveera", id(1)]]),
  productsByName: new Map([["flatbar40", id(2)]]),
  designationsByName: new Map([["purchasemanager", id(3)]]),
  departmentsByName: new Map([["purchase", id(4)]]),
};

/** One invented client filling EVERY column of the template (numbers typed as numbers, the way Excel stores them). */
const FULL: Record<string, string | number> = {
  name: "Template Test Engineering Pvt Ltd", gstin: "24AAAAA0000A1Z5", reference: "Trade fair", salesRep: "Mihir Veera", grade: "B", tags: "Repeat, Priority",
  customerTypes: "OEM, Traders", industryTypes: "Automotive", products: "Flat Bar 40", panNo: "AAAAA0000A", msmeUdyamNo: "UDYAM-GJ-01-0000001",
  gstRegistrationType: "Regular", state: "Gujarat", tinNumber: "24000000000", testCertificateNeeded: "Yes", website: "example.test", tcsApplicable: "No",
  paymentTerms: "100% Advance", freightCharges: "To Pay", creditDays: 30, creditLimit: 500000, transporter: "VRL", quantityDeviation: "+/- 5%",
  otherReferences: "PO 123", notes: "Invented test row", exportClient: "Yes", iecNumber: "0000000000", currency: "USD", country: "India",
  contactType: "Purchase Contact", contactFirstName: "Ravi", contactLastName: "Test", contactNo: "9000000000", contactEmail: "ravi@example.test",
  contactDesignation: "Purchase Manager", contactDepartment: "Purchase", contactNotes: "After 4pm",
  addressType: "Billing Address", addressStreet: "1 Test Road", addressCity: "Surat", addressState: "Gujarat", addressCountry: "India", addressPinCode: "395001",
  addressEmail: "billing@example.test",
  bankAccountName: "Template Test Engineering", bankName: "Test Bank", bankAccountNo: "000111222333", bankIfscSwift: "TEST0000001", bankBranch: "Ring Road",
  bankAccountType: "Current", focusedView: "Yes", isActive: "Active",
};

/** Fill the downloaded template like a person would, then read it back like Upload file does. */
async function fillAndUpload(rows: Record<string, string | number>[]) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildClientTemplateWorkbook(options)) as unknown as ExcelJS.Buffer);
  const ws = wb.getWorksheet(TEMPLATE_SHEET_NAME)!;
  const headings = (ws.getRow(1).values as string[]).slice(1);
  rows.forEach((row, r) => {
    for (const [key, value] of Object.entries(row)) {
      const label = COLUMN_BY_KEY.get(key)!.label;
      const c = headings.findIndex((x) => x === label || x === `${label} *`);
      expect(c, key).toBeGreaterThanOrEqual(0);
      ws.getCell(r + 2, c + 1).value = value;
    }
  });
  const file = new Uint8Array(await wb.xlsx.writeBuffer());
  // components/forms/client-bulk-import.tsx → onFile: sheet one, to CSV, the shared parser, the heading match.
  const read = XLSX.read(file, { type: "array" });
  const parsed = parseDelimited(XLSX.utils.sheet_to_csv(read.Sheets[read.SheetNames[0]!]!, { blankrows: false }));
  return { headings, parsed, mapped: mapUploadedSheet(parsed) };
}

const inserted = (table: unknown) => h.inserts.filter((i) => i.table === table).map((i) => i.values);

beforeEach(() => {
  h.existing = [{ name: "Already On Record Ltd" }];
  h.inserts = [];
});

describe("the downloaded template, filled in and uploaded", () => {
  let upload: Awaited<ReturnType<typeof fillAndUpload>>;
  beforeAll(async () => {
    upload = await fillAndUpload([FULL, { name: "Only A Name Co" }]);
  });

  it("every one of its headings is recognised by the upload — nothing is reported as unrecognised", () => {
    expect(upload.headings).toHaveLength(CLIENT_BULK_COLUMNS.length);
    expect(upload.mapped.recognised).toBe(CLIENT_BULK_COLUMNS.length);
    expect(upload.mapped.unmatched).toEqual([]);
    // Every column was filled on the first row, so every column comes into the sheet, in catalogue order.
    expect(upload.mapped.columns).toEqual(CLIENT_BULK_COLUMNS.map((c) => c.key));
    expect(upload.mapped.rows).toHaveLength(2);
  });

  it("passes the sheet's own cell rules — the full row and the Company-only row (every other column optional)", () => {
    for (const row of upload.mapped.rows) {
      for (const [key, value] of Object.entries(row)) expect(validateCell(COLUMN_BY_KEY.get(key)!, value, options), `${key}=${value}`).toBeNull();
    }
    expect(upload.mapped.rows[1]!.name).toBe("Only A Name Co");
    expect(Object.entries(upload.mapped.rows[1]!).filter(([k, v]) => k !== "name" && v !== "")).toEqual([]);
  });

  it("the import writes every column it advertises — the client's fields, one contact, one address, one bank account, the products and both flags", async () => {
    const res = await bulkImportClients({ rows: upload.mapped.rows });
    expect(res).toEqual({ ok: true, created: 2, rowErrors: [] });

    const [full, bare] = inserted(schema.customerMasters) as Record<string, unknown>[];
    expect(full).toMatchObject({
      name: FULL.name, gstin: FULL.gstin, referenceBy: FULL.reference, salesRepId: id(1), volumeClass: "B", tags: ["Repeat", "Priority"],
      customerTypes: ["OEM", "Traders"], industryTypes: ["Automotive"], panNo: FULL.panNo, msmeUdyamNo: FULL.msmeUdyamNo, gstRegistrationType: "Regular",
      state: "Gujarat", tinNumber: FULL.tinNumber, testCertificateNeeded: true, website: FULL.website, tcsApplicable: false, paymentTerms: "100% Advance",
      freightCharges: "To Pay", creditPeriodDays: 30, creditLimit: "500000", transporter: "VRL", quantityDeviation: "+/- 5%", otherReferences: "PO 123",
      notes: "Invented test row", exportClient: "Yes", iecNumber: FULL.iecNumber, currency: "USD", country: "India", city: "Surat",
      code: "90001", kycStage: "complete", focusedView: true, isActive: true,
    });
    expect(inserted(schema.customerContacts)).toEqual([
      [expect.objectContaining({ contactType: "purchase", firstName: "Ravi", lastName: "Test", contactNo: "9000000000", email: "ravi@example.test", designationId: id(3), departmentId: id(4), notes: "After 4pm", isPrimary: true })],
    ]);
    expect(inserted(schema.customerAddresses)).toEqual([
      [expect.objectContaining({ addressType: "billing", line1: "1 Test Road", city: "Surat", state: "Gujarat", country: "India", pinCode: "395001", email: "billing@example.test" })],
    ]);
    expect(inserted(schema.customerBankAccounts)).toEqual([
      [expect.objectContaining({ accountName: "Template Test Engineering", bankName: "Test Bank", accountNo: "000111222333", ifscSwift: "TEST0000001", branch: "Ring Road", accountType: "Current", isPrimary: true })],
    ]);
    expect(JSON.stringify(inserted(schema.customerProductMap))).toContain(id(2));

    // The Company-only row: blanks take their documented defaults (Focused View No, Status Active, TCS/Test Certificate No).
    expect(bare).toMatchObject({ name: "Only A Name Co", code: "90002", focusedView: false, isActive: true, testCertificateNeeded: false, tcsApplicable: false, gstin: null, salesRepId: null });
  });
});

describe("existing validation and duplicate handling, through the template", () => {
  it("a company already on record, one repeated in the file and a value off a fixed list are each reported by row and skipped; the good row still imports", async () => {
    const { mapped } = await fillAndUpload([
      { name: "Fresh Test Co" },
      { name: "already on record ltd." }, // case and punctuation blind, as before
      { name: "Fresh Test Co" },
      { name: "Bad Rep Test Co", salesRep: "Nobody Called This" },
    ]);
    expect(mapped.columns).toEqual(["name", "salesRep"]); // only the columns the file fills come into the sheet
    const res = await bulkImportClients({ rows: mapped.rows });
    expect(res).toEqual({
      ok: true,
      created: 1,
      rowErrors: [
        { row: 4, message: "Nobody Called This — not in Sales Co-ordinator." },
        { row: 2, message: "already on record ltd. is already in the Client Master." },
        { row: 3, message: "Fresh Test Co appears more than once in this sheet." },
      ],
    });
    expect((inserted(schema.customerMasters) as { name: string }[]).map((r) => r.name)).toEqual(["Fresh Test Co"]);
  });

  it("an unchanged template uploads nothing — it has no sample rows", async () => {
    const { parsed, mapped } = await fillAndUpload([]);
    expect(parsed.rows).toEqual([]);
    expect(mapped.rows).toEqual([]);
    expect(await bulkImportClients({ rows: [] as SheetRow[] })).toEqual({ ok: false, error: "Every row is blank." });
    expect(h.inserts).toEqual([]);
  });
});
