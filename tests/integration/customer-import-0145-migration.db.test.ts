import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Migration 0145 (Customer Master import, duplicate flags, who last edited) and its rollback, on an in-memory PGlite
// database built from db/schema.ts. Nothing here can reach a shared or production database, and nothing applies 0145
// anywhere else. The tables start in their pre-0145 shape: the column and index 0145 adds are taken off first.
import * as schema from "@/db/schema";
import { CUSTOMER_0145_PROBE } from "@/lib/masters/customer-0145-probe";
import { createTestDb } from "./_pglite";

const SQL = readFileSync(resolve(__dirname, "../../db/migrations/0145_customer_import_duplicates.sql"), "utf8");
const ROLLBACK = readFileSync(resolve(__dirname, "../../db/rollback/0145_customer_import_duplicates.rollback.sql"), "utf8");

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let emp = "";

const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const count = async (q: string, params: unknown[] = []) => Number((await one<{ n: number }>(q, params)).n);
const indexNames = async () =>
  (await pg.query<{ indexname: string }>(`select indexname from pg_indexes where tablename = 'customer_masters' order by 1`)).rows.map((r) => r.indexname);

beforeAll(async () => {
  const made = await createTestDb({ employees: schema.employees, customerMasters: schema.customerMasters, lookupItems: schema.lookupItems });
  pg = made.pg;
  // Back to the shape production has before 0145 — plus what earlier migrations add beyond db/schema.ts.
  // (db/schema.ts never declares updated_by_id — see the note on customerMasters — so only the index comes off.)
  await pg.exec(`
    alter table customer_masters drop column if exists updated_by_id;
    drop index if exists customer_masters_gstin_norm_idx;
    create unique index customer_masters_code_uq on customer_masters (lower(code)) where code is not null;
    create unique index lookup_items_key_label_uq on lookup_items (list_key, lower(label));
    -- Supabase grants every new table to its REST roles by default; the migration must take that away.
    create role anon nologin; create role authenticated nologin;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    -- Uniqueness on GSTIN that db/schema.ts does not declare, in each form 0145 relaxes.
    alter table customer_masters add constraint planted_gstin_key unique (gstin);
    create unique index planted_gstin_upper_uq on customer_masters (upper(gstin));
  `);
  emp = (await one<{ id: string }>(`insert into employees (name, email, role) values ('Asha', 'asha@example.test', 'both') returning id`)).id;
  await pg.query(`insert into lookup_items (list_key, label, sort_order) values ('gst_registration_type', 'Regular', 10), ('gst_registration_type', 'Deemed Export', 70)`);
  await pg.query(`insert into customer_masters (name, code, gstin) values ('Made Up Alpha Ltd', '00001', '24AAAAA0000A1Z5')`);
}, 180_000);
afterAll(async () => {
  await pg?.close();
});

describe("0145 on the pre-0145 shape", () => {
  it("before: a second customer with the same GSTIN is refused by the planted rule", async () => {
    await expect(pg.query(`insert into customer_masters (name, code, gstin) values ('Made Up Beta Ltd', '00002', '24AAAAA0000A1Z5')`)).rejects.toThrow();
  });

  it("the app's 0145 probe says 'not yet' before the migration", async () => {
    expect(await one(CUSTOMER_0145_PROBE)).toEqual({ updatedBy: false, reviews: false });
  });

  it("applies cleanly and again (safe to re-run)", async () => {
    await pg.exec(SQL);
    await pg.exec(SQL);
  });

  it("the app's 0145 probe sees both additions afterwards", async () => {
    expect(await one(CUSTOMER_0145_PROBE)).toEqual({ updatedBy: true, reviews: true });
  });

  it("adds updated_by_id, pointing at employees and cleared when the employee is deleted", async () => {
    const col = await one<{ data_type: string; is_nullable: string }>(
      `select data_type, is_nullable from information_schema.columns where table_name = 'customer_masters' and column_name = 'updated_by_id'`,
    );
    expect(col).toEqual({ data_type: "uuid", is_nullable: "YES" });
    const fk = await one<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'customer_masters'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%updated_by_id%'`,
    );
    expect(fk.def).toMatch(/REFERENCES employees\(id\) ON DELETE SET NULL/);
  });

  it("drops only the uniqueness on GSTIN; the customer code stays unique", async () => {
    const names = await indexNames();
    expect(names).not.toContain("planted_gstin_key");
    expect(names).not.toContain("planted_gstin_upper_uq");
    expect(names).toContain("customer_masters_code_uq");
    expect(names).toContain("customer_masters_gstin_norm_idx");
    expect(await count(`select count(*)::int as n from pg_constraint where conrelid = 'customer_masters'::regclass and contype = 'u'`)).toBe(0);
    const norm = await one<{ indisunique: boolean }>(`select indisunique from pg_index where indexrelid = 'customer_masters_gstin_norm_idx'::regclass`);
    expect(norm.indisunique).toBe(false);
    // Two customers may now share a GSTIN …
    await pg.query(`insert into customer_masters (name, code, gstin) values ('Made Up Beta Ltd', '00002', ' 24aaaaa0000a1z5 ')`);
    // … and the code is still unique.
    await expect(pg.query(`insert into customer_masters (name, code) values ('Made Up Gamma Ltd', '00001')`)).rejects.toThrow();
  });

  it("a lookup on the cleaned-up GSTIN finds both customers", async () => {
    const rows = (
      await pg.query<{ name: string }>(
        `select name from customer_masters where upper(regexp_replace(gstin, '\\s+', '', 'g')) = '24AAAAA0000A1Z5' and gstin is not null and btrim(gstin) <> '' order by name`,
      )
    ).rows.map((r) => r.name);
    expect(rows).toEqual(["Made Up Alpha Ltd", "Made Up Beta Ltd"]);
  });

  it("creates customer_duplicate_reviews with RLS on and the REST roles revoked", async () => {
    const rls = await one<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relname = 'customer_duplicate_reviews'`);
    expect(rls.relrowsecurity).toBe(true);
    for (const role of ["anon", "authenticated"]) {
      expect(await count(`select count(*)::int as n from information_schema.role_table_grants where table_name = 'customer_duplicate_reviews' and grantee = $1`, [role])).toBe(0);
    }
    const [a, b] = (await pg.query<{ id: string }>(`select id from customer_masters order by name limit 2`)).rows.map((r) => r.id);
    await pg.query(`insert into customer_duplicate_reviews (kind, group_key, member_ids, marked_by_id) values ('gstin', '24AAAAA0000A1Z5', array[$1, $2]::uuid[], $3)`, [a, b, emp]);
    await expect(pg.query(`insert into customer_duplicate_reviews (kind, group_key, member_ids) values ('other', 'x', array[$1, $2]::uuid[])`, [a, b])).rejects.toThrow();
    await expect(pg.query(`insert into customer_duplicate_reviews (kind, group_key, member_ids) values ('name', 'x', array[$1]::uuid[])`, [a])).rejects.toThrow();
    await expect(pg.query(`insert into customer_duplicate_reviews (kind, group_key, member_ids) values ('name', '  ', array[$1, $2]::uuid[])`, [a, b])).rejects.toThrow();
  });

  it("adds Consumer to the GST Registration Type list once, after Deemed Export", async () => {
    const rows = (await pg.query<{ label: string; sort_order: number }>(`select label, sort_order from lookup_items where list_key = 'gst_registration_type' order by sort_order`)).rows;
    expect(rows).toEqual([
      { label: "Regular", sort_order: 10 },
      { label: "Deemed Export", sort_order: 70 },
      { label: "Consumer", sort_order: 80 },
    ]);
  });

  it("changed no existing customer", async () => {
    const alpha = await one<{ name: string; code: string; gstin: string; updated_by_id: string | null }>(
      `select name, code, gstin, updated_by_id from customer_masters where code = '00001'`,
    );
    expect(alpha).toEqual({ name: "Made Up Alpha Ltd", code: "00001", gstin: "24AAAAA0000A1Z5", updated_by_id: null });
  });
});

describe("0145 rollback", () => {
  it("refuses while a Not a duplicate mark exists, and changes nothing", async () => {
    await expect(pg.exec(ROLLBACK)).rejects.toThrow(/0145 rollback refused/);
    expect(await count(`select count(*)::int as n from customer_duplicate_reviews`)).toBe(1);
    expect(await indexNames()).toContain("customer_masters_gstin_norm_idx");
  });

  it("with no marks, removes what 0145 added and keeps every customer", async () => {
    await pg.exec(`delete from customer_duplicate_reviews`);
    await pg.exec(ROLLBACK);
    expect(await count(`select count(*)::int as n from pg_class where relname = 'customer_duplicate_reviews'`)).toBe(0);
    expect(await indexNames()).not.toContain("customer_masters_gstin_norm_idx");
    expect(await count(`select count(*)::int as n from information_schema.columns where table_name = 'customer_masters' and column_name = 'updated_by_id'`)).toBe(0);
    expect(await count(`select count(*)::int as n from customer_masters`)).toBe(2);
    expect(await count(`select count(*)::int as n from lookup_items where label = 'Consumer'`)).toBe(1);
    expect(await one(CUSTOMER_0145_PROBE)).toEqual({ updatedBy: false, reviews: false });
    // And 0145 can be applied again afterwards.
    await pg.exec(SQL);
  });
});
