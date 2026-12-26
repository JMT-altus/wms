import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Tally Data Import's Vendor Master category once migration 0146 is applied, through the real server actions, on an
// in-memory PGlite database. Made-up vendors only. Before 0146 it works as it always has: tests/integration/tally-import.db.test.ts.
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | { id: string; email: string; name: string; isActive: boolean; isAdmin: boolean; departmentId: null } };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (f: unknown) => f, updateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => h.me,
  requireAdmin: async () => {
    if (!h.me?.isActive || !h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import type { TallyCategoryKey } from "@/lib/tally/categories";
import { chunkRows, planRows, type RawRow } from "@/lib/tally/plan";
import { __resetVendor0146ForTests } from "@/lib/vendors/vendor-0146";

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let actions: typeof import("@/app/(forms-module)/forms/tally-import/actions");
let me: string;
let seq = 0;
const hash = () => `f${String(++seq).padStart(63, "0")}`;
const rows = (...r: string[][]): RawRow[] => r.map((cells, i) => ({ rowNo: i + 2, cells }));
const count = async (t: string) => (await pg.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0]!.n;

async function run(category: TallyCategoryKey, data: RawRow[], mapping: Record<string, number>, headers: string[]) {
  const started = await actions.startTallyImport({ category, fileName: `${category}.csv`, fileHash: hash(), sheetName: "S", headers, sample: data.slice(0, 20), mapping, totalRows: data.length, asOfDate: null, direction: null, includeAttention: true, confirm: true });
  if (!started.ok) throw new Error(started.error);
  const plan = planRows(category, data, mapping, { today: "2026-12-26", asOfDate: null, direction: null });
  for (const c of chunkRows(data, plan.rows)) await actions.importTallyChunk({ batchId: started.batchId, rows: c });
  const done = await actions.finishTallyImport(started.batchId);
  return done.ok ? done.batch : null;
}

const VENDOR_HEADERS = ["Name", "Alias", "GSTIN", "PAN", "Group", "Phone", "Email", "Address", "State", "Credit Days"];
const VENDOR_MAP = { name: 0, code: 1, gstin: 2, pan: 3, tallyGroup: 4, phone: 5, email: 6, address: 7, state: 8, creditDays: 9 };

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    fieldPermissionGrants: schema.fieldPermissionGrants,
    collectionMasterImports: schema.collectionMasterImports,
    collectionMasterCompanies: schema.collectionMasterCompanies,
    products: schema.products,
    lookupItems: schema.lookupItems,
    productSkus: schema.productSkus,
  });
  pg = made.pg;
  h.db = made.db;
  await pg.exec("create sequence if not exists customer_masters_code_seq start 1");
  await pg.exec(readFileSync(resolve(__dirname, "../../db/migrations/0122_tally_import.sql"), "utf8"));
  await pg.exec(readFileSync(resolve(__dirname, "../../db/migrations/0127_sales_order_details.sql"), "utf8"));
  // A vendor saved before 0146, without a code: 0146 gives it V00001.
  await pg.query(`insert into vendor_masters (name, name_key) values ('Made Up Existing Supplier', 'madeupexistingsupplier')`);
  await pg.exec(readFileSync(resolve(__dirname, "../../db/migrations/0146_vendor_master.sql"), "utf8"));
  __resetVendor0146ForTests();
  me = (await pg.query<{ id: string }>(`insert into employees (name, email, role, is_admin) values ('Made Up Importer', 'importer@example.test', 'both', true) returning id`)).rows[0]!.id;
  await pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ('tally.import', 'employee', $1, true)`, [me]);
  actions = await import("@/app/(forms-module)/forms/tally-import/actions");
}, 180_000);
afterAll(async () => {
  await pg?.close();
});
beforeEach(() => {
  h.me = { id: me, email: "importer@example.test", name: "Made Up Importer", isActive: true, isAdmin: true, departmentId: null };
});

describe("Tally Data Import → Vendor Master, after 0146", () => {
  it("a new vendor gets the next code of the series; the file's alias/code goes to Alias; phone, email and address to the primary contact and address", async () => {
    const batch = await run(
      "vendor-master",
      rows(
        ["Made Up Delta Metals", "DM-01", "24ABCDE1234F1Z5", "ABCDE1234F", "Sundry Creditors", "0261 555555", "delta@example.test", "5 Test Lane, Surat", "Gujarat", "45"],
        ["made up existing supplier", "ES", "", "", "", "", "", "", "", ""],
      ),
      VENDOR_MAP,
      VENDOR_HEADERS,
    );
    expect(batch).toMatchObject({ importedRows: 1, skippedRows: 1 });
    const v = (
      await pg.query<Record<string, unknown>>(
        `select v.code, v.alias, v.gstin, v.pan_no, v.tally_group, v.state, v.credit_period_days, v.import_batch_id is not null as linked,
                c.phone, c.email, c.is_primary as contact_primary, a.line1, a.is_primary as address_primary
         from vendor_masters v
         left join vendor_contacts c on c.vendor_master_id = v.id
         left join vendor_addresses a on a.vendor_master_id = v.id
         where v.name = 'Made Up Delta Metals'`,
      )
    ).rows;
    expect(v).toEqual([
      {
        code: "V00002",
        alias: "DM-01",
        gstin: "24ABCDE1234F1Z5",
        pan_no: "ABCDE1234F",
        tally_group: "Sundry Creditors",
        state: "Gujarat",
        credit_period_days: 45,
        linked: true,
        phone: "0261 555555",
        email: "delta@example.test",
        contact_primary: true,
        line1: "5 Test Lane, Surat",
        address_primary: true,
      },
    ]);
    // Matching is as before: the existing vendor (by name) is skipped and left as it was.
    expect((await pg.query(`select code, alias from vendor_masters where name = 'Made Up Existing Supplier'`)).rows).toEqual([{ code: "V00001", alias: null }]);
  });

  it("a repeat import adds nothing", async () => {
    const before = { v: await count("vendor_masters"), c: await count("vendor_contacts"), a: await count("vendor_addresses") };
    const batch = await run("vendor-master", rows(["MADE UP DELTA METALS", "DM-01", "", "", "", "0261 555555", "", "", "", ""]), VENDOR_MAP, VENDOR_HEADERS);
    expect(batch).toMatchObject({ importedRows: 0, skippedRows: 1 });
    expect({ v: await count("vendor_masters"), c: await count("vendor_contacts"), a: await count("vendor_addresses") }).toEqual(before);
  });

  it("a purchase invoice still links to the vendor", async () => {
    await run("purchase-invoices", rows(["PI-1", "1-Apr-25", "Made Up Delta Metals", "100"]), { documentNo: 0, documentDate: 1, partyName: 2, amount: 3 }, ["Voucher No.", "Date", "Party", "Amount"]);
    const r = (await pg.query<{ name: string }>(`select v.name from tally_documents d join vendor_masters v on v.id = d.vendor_master_id where d.document_no = 'PI-1'`)).rows;
    expect(r).toEqual([{ name: "Made Up Delta Metals" }]);
  });
});
