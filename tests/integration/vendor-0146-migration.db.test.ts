import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Migration 0146 (the full Vendor Master) and its rollback, on an in-memory PGlite database: the tables as migration
// 0122 creates them, then 0146 itself. Made-up vendors only. Nothing here can reach a shared or production database,
// and nothing applies 0146 anywhere else.
import * as schema from "@/db/schema";
import { VENDOR_0146_PROBE } from "@/lib/vendors/vendor-0146-probe";
import { createTestDb } from "./_pglite";

const M0122 = readFileSync(resolve(__dirname, "../../db/migrations/0122_tally_import.sql"), "utf8");
const SQL = readFileSync(resolve(__dirname, "../../db/migrations/0146_vendor_master.sql"), "utf8");
const ROLLBACK = readFileSync(resolve(__dirname, "../../db/rollback/0146_vendor_master.rollback.sql"), "utf8");
const NEW_TABLES = ["vendor_import_batches", "vendor_contacts", "vendor_addresses", "vendor_bank_accounts", "vendor_bank_account_events", "vendor_duplicate_reviews"];

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let emp = "";
const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const count = async (q: string, params: unknown[] = []) => Number((await one<{ n: number }>(q, params)).n);
const ready = async () => (await one<{ ready: boolean }>(VENDOR_0146_PROBE)).ready;

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    collectionMasterImports: schema.collectionMasterImports,
    collectionMasterCompanies: schema.collectionMasterCompanies,
    lookupItems: schema.lookupItems,
  });
  pg = made.pg;
  await pg.exec(`
    create role anon nologin; create role authenticated nologin;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  `);
  await pg.exec(M0122);
  emp = (await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Admin', 'admin@example.test', 'both') returning id`)).id;
  // Vendors saved before 0146: one from Tally with its alias in the code and a phone, email and address; one with a
  // V-code typed by hand; one with no code; and one that shares a GSTIN.
  await pg.query(
    `insert into vendor_masters (name, name_key, code, gstin, phone, email, address) values
      ('Made Up Legacy One', 'madeuplegacyone', 'ACME-1', '24AAAAA0000A1Z5', '0261 000000', 'one@example.test', '1 Test Road, Surat'),
      ('Made Up Legacy Two', 'madeuplegacytwo', 'V00007', null, null, null, null),
      ('Made Up Legacy Three', 'madeuplegacythree', null, '24AAAAA0000A1Z5', null, null, null)`,
  );
}, 180_000);
afterAll(async () => {
  await pg?.close();
});

describe("0146 on the pre-0146 shape", () => {
  it("the app's probe says 'not yet' before the migration", async () => {
    expect(await ready()).toBe(false);
  });

  it("applies cleanly, and again (safe to run twice)", async () => {
    await pg.exec(SQL);
    await pg.exec(SQL);
    expect(await ready()).toBe(true);
  });

  it("adds the vendor columns, with the JSON fields defaulting to an empty object", async () => {
    const cols = (await pg.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'vendor_masters'`)).rows.map((r) => r.column_name);
    for (const c of ["tally_guid", "other_gstin", "gst_registration_type", "tin_no", "mailing_name", "alias", "notes", "website", "msme_no", "payment_terms", "tally_data", "as_imported", "updated_by_id", "vendor_import_batch_id"]) expect(cols).toContain(c);
    expect(await one(`select tally_data, as_imported from vendor_masters where code = 'ACME-1'`)).toEqual({ tally_data: {}, as_imported: {} });
    await expect(pg.query(`update vendor_masters set tally_data = '[]'::jsonb where code = 'ACME-1'`)).rejects.toThrow();
  });

  it("changed no saved value; a vendor without a code got the next V-code after the highest", async () => {
    const rows = (await pg.query<{ name: string; code: string; gstin: string | null; phone: string | null }>(`select name, code, gstin, phone from vendor_masters order by name`)).rows;
    expect(rows).toEqual([
      { name: "Made Up Legacy One", code: "ACME-1", gstin: "24AAAAA0000A1Z5", phone: "0261 000000" },
      { name: "Made Up Legacy Three", code: "V00008", gstin: "24AAAAA0000A1Z5", phone: null },
      { name: "Made Up Legacy Two", code: "V00007", gstin: null, phone: null },
    ]);
    expect(Number((await one<{ n: string }>(`select nextval('vendor_masters_code_seq') as n`)).n)).toBe(9);
  });

  it("copied the old phone, email and address into a contact and an address once, not again on the second run", async () => {
    expect(await count(`select count(*)::int as n from vendor_contacts`)).toBe(1);
    expect(await one(`select c.phone, c.email, c.is_primary from vendor_contacts c join vendor_masters v on v.id = c.vendor_master_id where v.code = 'ACME-1'`)).toEqual({ phone: "0261 000000", email: "one@example.test", is_primary: true });
    expect(await count(`select count(*)::int as n from vendor_addresses`)).toBe(1);
    expect(await one(`select line1 from vendor_addresses`)).toEqual({ line1: "1 Test Road, Surat" });
  });

  it("two vendors may share a GSTIN; Tally ID and code are unique, ignoring case", async () => {
    await pg.query(`update vendor_masters set tally_guid = 'Guid-A' where code = 'ACME-1'`);
    await expect(pg.query(`update vendor_masters set tally_guid = 'guid-a' where code = 'V00007'`)).rejects.toThrow();
    await pg.query(`update vendor_masters set tally_guid = null where code = 'V00007'`);
    await expect(pg.query(`insert into vendor_masters (name, name_key, code) values ('Made Up Four', 'madeupfour', 'v00007')`)).rejects.toThrow();
    await pg.query(`insert into vendor_masters (name, name_key, gstin) values ('Made Up Five', 'madeupfive', '24AAAAA0000A1Z5')`);
    expect(await count(`select count(*)::int as n from vendor_masters where gstin = '24AAAAA0000A1Z5'`)).toBe(3);
  });

  it("row-level security on every new table and on vendor_masters; the REST roles get nothing", async () => {
    for (const t of [...NEW_TABLES, "vendor_masters"]) {
      expect((await one<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relname = $1`, [t])).relrowsecurity).toBe(true);
      for (const role of ["anon", "authenticated"]) {
        expect(await count(`select count(*)::int as n from information_schema.role_table_grants where table_name = $1 and grantee = $2`, [t, role])).toBe(0);
      }
    }
    for (const role of ["anon", "authenticated"]) {
      expect((await one<{ ok: boolean }>(`select has_sequence_privilege($1, 'vendor_masters_code_seq', 'USAGE') as ok`, [role])).ok).toBe(false);
    }
  });

  it("the checks refuse what cannot be: a bank event's action, a mark of one vendor, a bad import mode", async () => {
    const v = (await one<{ id: string }>(`select id from vendor_masters where code = 'ACME-1'`)).id;
    await pg.query(`insert into vendor_bank_account_events (vendor_master_id, vendor_name, action, new_value, changed_by_id) values ($1, 'x', 'added', '{}'::jsonb, $2)`, [v, emp]);
    await expect(pg.query(`insert into vendor_bank_account_events (vendor_master_id, vendor_name, action) values ($1, 'x', 'deleted')`, [v])).rejects.toThrow();
    await expect(pg.query(`insert into vendor_duplicate_reviews (kind, group_key, member_ids) values ('name', 'x', array[$1]::uuid[])`, [v])).rejects.toThrow();
    await expect(pg.query(`insert into vendor_import_batches (file_name, mode) values ('f.xlsx', 'overwrite')`)).rejects.toThrow();
  });
});

describe("0146 rollback", () => {
  it("removes what 0146 added and keeps every vendor; 0146 can be applied again", async () => {
    await pg.exec(ROLLBACK);
    for (const t of NEW_TABLES) expect(await count(`select count(*)::int as n from pg_class where relname = $1`, [t])).toBe(0);
    expect(await count(`select count(*)::int as n from information_schema.columns where table_name = 'vendor_masters' and column_name = 'tally_data'`)).toBe(0);
    expect(await count(`select count(*)::int as n from pg_class where relname = 'vendor_masters_code_seq'`)).toBe(0);
    expect(await count(`select count(*)::int as n from vendor_masters`)).toBe(4);
    expect(await ready()).toBe(false);
    await pg.exec(SQL);
    expect(await ready()).toBe(true);
  });
});
