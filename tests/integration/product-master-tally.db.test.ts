import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

// REAL-POSTGRES tests (in-memory PGlite) of the Tally Product Master import, the REAL product actions, their
// permissions, and the things that read products. Nothing here can reach a shared or production database.
type Me = { id: string; isAdmin: boolean; isActive: boolean; email: string; name: string; departmentId: null };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => h.me,
  requireAdmin: async () => { if (!h.me?.isAdmin) throw new Error("Forbidden"); return h.me; },
}));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import { parseTallyWorkbook, type TallyWorkbook } from "@/lib/products/tally-parse";
import { applyImport, previewImport, StalePreviewError } from "@/lib/products/tally-apply";
import { buildSalesOrderMasters, findProduct } from "@/lib/tally/sales-order-match";
import { partyKey } from "@/lib/tally/values";

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let db: typeof import("@/lib/db").db;
let masters: typeof import("@/app/(masters-module)/masters/actions");
let setup: typeof import("@/app/(masters)/master-setup/actions");
let catalogue: typeof import("@/lib/queries/product-catalogue");
let kyc: typeof import("@/lib/queries/client-kyc");
let filters: typeof import("@/lib/products/filters");

const admin: Me = { id: "", isAdmin: true, isActive: true, email: "a@example.test", name: "a", departmentId: null };
const staff: Me = { ...admin, id: "", isAdmin: false, email: "s@example.test", name: "s" };

const item = (n: number, name: string, over: Partial<TallyWorkbook["items"][number]> = {}): TallyWorkbook["items"][number] => ({
  row: n + 1, guid: `co-0000000${n}`, name, group: "EM IE2", category: "HM", description: null, alias: null, mailingName: null,
  hsnCode: "8501", hsnDescription: null, uom: "NO", gstApplicable: true, gstSupplyType: "Goods", raw: { $Name: name }, ...over,
});
const book = (items: TallyWorkbook["items"]): TallyWorkbook => ({
  items,
  groups: [{ guid: "g-2", name: "EM IE2", parent: "EM" }, { guid: "g-1", name: "EM", parent: null }],
  categories: [{ guid: "c-1", name: "HM", parent: null }],
  sheets: [], errors: [],
});
const q = async <T = Record<string, unknown>>(text: string, p: unknown[] = []) => (await pg.query<T>(text, p)).rows;
const apply = (wb: TallyWorkbook) => applyImport(db, wb, { actorId: admin.id, fileName: "t.xlsx" });
const productId = async (name: string) => (await q<{ id: string }>(`select id from products where name = $1`, [name]))[0]!.id;

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, customerMasters: schema.customerMasters, customerProductMap: schema.customerProductMap,
    importBatches: schema.importBatches, tallyStockCategories: schema.tallyStockCategories, productCategories: schema.productCategories,
    products: schema.products, productSkus: schema.productSkus, productTallyRecords: schema.productTallyRecords, tallyDocuments: schema.tallyDocuments,
  });
  pg = made.pg;
  h.db = made.db;
  db = made.db as unknown as typeof db;
  for (const m of [admin, staff]) m.id = (await q<{ id: string }>(`insert into employees (name, email, role) values ($1, $2, 'both') returning id`, [m.name, m.email]))[0]!.id;
  await pg.query(`insert into module_access_grants (module_id, subject_type, subject_id, allowed) values ('masters', 'employee', $1, true)`, [staff.id]);
  masters = await import("@/app/(masters-module)/masters/actions");
  setup = await import("@/app/(masters)/master-setup/actions");
  catalogue = await import("@/lib/queries/product-catalogue");
  kyc = await import("@/lib/queries/client-kyc");
  filters = await import("@/lib/products/filters");
  h.me = admin;
}, 120_000);
afterAll(async () => { await pg?.close(); });

describe("import", () => {
  const base = () => book([item(1, "EM IE2 HM 1.00P4 B5"), item(2, "EM  IE2 HM 2.00P4 B3"), item(3, "Hand Made Twin")]);

  it("creates products and SKUs, keeps hand-made rows and reports them as conflicts", async () => {
    await q(`insert into products (name) values ('hand made twin'), ('VFD')`);
    const preview = await previewImport(db, base());
    expect(preview.summary).toMatchObject({ totalItems: 3, created: 2, conflicts: 1, updated: 0 });
    expect(await q(`select 1 from products`)).toHaveLength(2); // a preview writes nothing
    const { summary } = await apply(base());
    expect(summary).toMatchObject({ created: 2, conflicts: 1, skusCreated: 2 });
    const [p] = await q(`select p.name, p.tally_name, p.hp, p.code, c.name cat, up.name parent, s.sku_code, s.tally_item_name, s.uom from products p join product_categories c on c.id = p.category_id join product_categories up on up.id = c.parent_id join product_skus s on s.product_id = p.id where p.tally_guid = 'co-00000002'`);
    expect(p).toMatchObject({ name: "EM  IE2 HM 2.00P4 B3", tally_name: "EM  IE2 HM 2.00P4 B3", hp: "2.00", code: "TLY-00000002", cat: "EM IE2", parent: "EM", sku_code: "TLY-00000002", uom: "NO" });
    expect((await q(`select specification from products where name = 'hand made twin'`))[0]).toEqual({ specification: null });
  });

  it("changes nothing when the same file is imported again", async () => {
    const { summary } = await apply(base());
    expect(summary).toMatchObject({ created: 0, updated: 0, unchanged: 2, skusCreated: 0, conflicts: 1 });
    expect((await q<{ n: number }>(`select count(*)::int n from product_skus`))[0]!.n).toBe(2);
    expect((await q<{ n: number }>(`select count(*)::int n from product_categories`))[0]!.n).toBe(2);
  });

  it("follows a Tally rename and HSN change but keeps what a person edited", async () => {
    const id = await productId("EM IE2 HM 1.00P4 B5");
    expect((await masters.saveMasterProduct(id, { name: "EM IE2 HM 1.00P4 B5", isActive: false, brand: "Hindustan" })).ok).toBe(true);
    await q(`update products set hsn_code = '9999' where id = $1`, [id]);
    const next = book([item(1, "EM IE2 HM 1.00P4 B5 NEW", { hsnCode: "8502" }), item(2, "EM  IE2 HM 2.00P4 B3", { hsnCode: "8503" })]);
    const { summary } = await apply(next);
    expect(summary).toMatchObject({ created: 0, updated: 2, keptEdits: 1 });
    expect((await q(`select name, hsn_code, brand, is_active from products where id = $1`, [id]))[0]).toEqual({ name: "EM IE2 HM 1.00P4 B5 NEW", hsn_code: "9999", brand: "Hindustan", is_active: false });
    expect((await q(`select tally_item_name from product_skus where product_id = $1`, [id]))[0]).toEqual({ tally_item_name: "EM IE2 HM 1.00P4 B5 NEW" });
  });

  it("refuses a confirm when the file or the data changed after the preview", async () => {
    const wb = book([item(4, "Fourth")]);
    const { fingerprint } = await previewImport(db, wb);
    await q(`insert into products (name) values ('Fourth')`);
    await expect(applyImport(db, wb, { actorId: admin.id, fileName: "t.xlsx", expectFingerprint: fingerprint })).rejects.toThrow(StalePreviewError);
    await q(`delete from products where name = 'Fourth'`);
  });

  it("writes nothing at all if any row fails", async () => {
    const before = (await q<{ n: number }>(`select count(*)::int n from products`))[0]!.n;
    await q(`create unique index boom on products (hsn_code) where hsn_code = 'DUP'`);
    await expect(apply(book([item(5, "Five", { hsnCode: "DUP" }), item(6, "Six", { hsnCode: "DUP" })]))).rejects.toThrow();
    expect((await q<{ n: number }>(`select count(*)::int n from products`))[0]!.n).toBe(before);
    expect(await q(`select status from import_batches where status = 'failed'`)).toHaveLength(1);
    await q(`drop index boom`);
  });
});

describe("editing, deleting and permissions", () => {
  it("writes only the fields a screen sends", async () => {
    const id = (await masters.saveMasterProduct(null, { name: "Manual", isActive: true, specification: "spec", description: "desc", brand: "B", hp: "3" })).ok && (await productId("Manual"));
    await masters.saveMasterProduct(id as string, { name: "Manual", code: "M1", isActive: true });
    expect((await q(`select code, specification, description, brand, hp from products where id = $1`, [id]))[0]).toEqual({ code: "M1", specification: "spec", description: "desc", brand: "B", hp: "3.00" });
  });

  it("assigns a category, and reports duplicates in words", async () => {
    const [cat] = await q<{ id: string }>(`select id from product_categories where name = 'EM'`);
    const id = await productId("Manual");
    expect((await masters.saveMasterProduct(id, { name: "Manual", categoryId: cat!.id, isActive: true })).ok).toBe(true);
    expect(await masters.saveMasterProduct(null, { name: "  manual ", isActive: true })).toEqual({ ok: false, error: "A product with that name already exists." });
    await q(`create unique index if not exists products_code_uq on products (lower(code)) where code is not null`);
    expect(await masters.saveMasterProduct(null, { name: "Other", code: "m1", isActive: true })).toEqual({ ok: false, error: "That product code is already in use." });
  });

  it("deletes only an unreferenced hand-made product", async () => {
    const tally = await productId("EM  IE2 HM 2.00P4 B3");
    expect(await masters.deleteMasterProduct(tally)).toMatchObject({ ok: false, error: expect.stringContaining("came from Tally") });
    const id = await productId("Manual");
    const [c] = await q<{ id: string }>(`insert into customer_masters (name) values ('Made Up Co') returning id`);
    await q(`insert into customer_product_map (customer_id, product_id) values ($1, $2)`, [c!.id, id]);
    expect(await masters.deleteMasterProduct(id)).toMatchObject({ ok: false, error: expect.stringContaining("customer record") });
    await q(`delete from customer_product_map`);
    expect((await masters.deleteMasterProduct(id)).ok).toBe(true);
  });

  it("keeps a category that holds products, and refuses a loop", async () => {
    const [em] = await q<{ id: string }>(`select id from product_categories where name = 'EM'`);
    const [ie2] = await q<{ id: string }>(`select id from product_categories where name = 'EM IE2'`);
    expect(await setup.deleteCategory(em!.id)).toMatchObject({ ok: false });
    expect(await setup.saveCategory(em!.id, { name: "EM", parentId: ie2!.id, isActive: true })).toEqual({ ok: false, error: "A category can't sit under one of its own sub-categories." });
  });

  it("lets a Masters member edit products but not categories, SKUs or imports", async () => {
    h.me = staff;
    const id = await productId("EM  IE2 HM 2.00P4 B3");
    expect((await masters.setMasterProductActive(id, false)).ok).toBe(true);
    expect((await masters.setMasterProductActive(id, true)).ok).toBe(true);
    await expect(setup.saveCategory(null, { name: "x" })).rejects.toThrow("Forbidden");
    await expect(setup.deleteSku(id)).rejects.toThrow("Forbidden");
    const route = await import("@/app/api/product-master/tally-import/route");
    expect((await route.POST(new Request("http://x.test/api", { method: "POST" }))).status).toBe(403);
    h.me = { ...staff, id: "00000000-0000-0000-0000-000000000000" };
    expect(await masters.setMasterProductActive(id, false)).toEqual({ ok: false, error: "You don't have access to Masters." });
    h.me = admin;
  });
});

describe("what else reads products", () => {
  it("matches a Sales Order line on the exact Tally name, and never on an inactive item", async () => {
    const products = await db.select({ id: schema.products.id, name: schema.products.name, code: schema.products.code, tallyName: schema.products.tallyName, isActive: schema.products.isActive }).from(schema.products);
    const skus = await db.select().from(schema.productSkus);
    const m = buildSalesOrderMasters([], products, skus);
    const hit = findProduct(m, partyKey("EM  IE2 HM 2.00P4 B3"));
    expect(hit).toMatchObject({ kind: "one", hit: { productId: await productId("EM  IE2 HM 2.00P4 B3") } });
    expect(findProduct(m, partyKey("EM IE2 HM 1.00P4 B5 NEW")).kind).toBe("none"); // deactivated above
  });

  it("keeps Client Master Product Types to hand-made entries", async () => {
    expect((await kyc.listActiveProductOptions()).map((p) => p.name).sort()).toEqual(["VFD", "hand made twin"]);
  });

  it("searches by SKU, filters by a parent category, pages and counts", async () => {
    const f = (o: Record<string, string>) => filters.productFilters(o);
    expect((await catalogue.searchProducts(f({ q: "tly-00000002" }))).rows.map((r) => r.name)).toEqual(["EM  IE2 HM 2.00P4 B3"]);
    const [em] = await q<{ id: string }>(`select id from product_categories where name = 'EM'`);
    expect((await catalogue.searchProducts(f({ category: em!.id }))).total).toBe(2);
    expect((await catalogue.searchProducts(f({ q: "100%" }))).total).toBe(0);
    const page = await catalogue.searchProducts(f({ page: "99", sort: "hp", dir: "desc" }), 1);
    expect(page).toMatchObject({ total: 4, pages: 4, page: 4 });
    const stats = await catalogue.getProductStats();
    expect(stats).toMatchObject({ total: 4, inactive: 1, skus: 2, categories: 2 });
    expect(stats.lastImport?.fileName).toBe("t.xlsx");
  });
});

const REAL = resolve(__dirname, "../../../Attendance master/Stock Item Master from TallyDB.xlsx");
describe.skipIf(!existsSync(REAL))("the real Stock Item Master file", () => {
  it("imports every item once and reconciles name by name", async () => {
    await q(`delete from product_tally_records`);
    await q(`delete from product_skus`);
    await q(`delete from customer_product_map`);
    await q(`delete from products`);
    await q(`delete from product_categories`);
    await q(`delete from tally_stock_categories`);
    const wb = parseTallyWorkbook(XLSX, readFileSync(REAL));
    expect([wb.items.length, wb.groups.length, wb.categories.length]).toEqual([4859, 98, 10]);
    expect((await apply(wb)).summary).toMatchObject({ created: 4859, conflicts: 0, rejected: 0, skusCreated: 4859 });
    const stored = new Map((await q<{ g: string; n: string; cat: string | null }>(`select p.tally_guid g, p.tally_name n, c.name cat from products p left join product_categories c on c.id = p.category_id`)).map((r) => [r.g, r]));
    expect(wb.items.filter((i) => stored.get(i.guid)?.n !== i.name || (stored.get(i.guid)!.cat ?? null) !== i.group)).toEqual([]);
    expect((await apply(wb)).summary).toMatchObject({ created: 0, updated: 0, unchanged: 4859, skusCreated: 0 });
  }, 180_000);
});

describe("migration 0149 and its rollback", () => {
  it("apply on top of the real 0081 tables, twice, and roll back", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
    const fresh = new PGlite({ extensions: { pg_trgm } });
    const sqlOf = (n: string) => readFileSync(resolve(__dirname, "../../db", n), "utf8");
    await fresh.exec("create table employees (id uuid primary key default gen_random_uuid())");
    await fresh.exec(sqlOf("migrations/0081_master_data.sql"));
    await fresh.exec(sqlOf("migrations/0083_masters_module.sql"));
    await fresh.exec(sqlOf("migrations/0149_product_master_tally.sql"));
    await fresh.exec(sqlOf("migrations/0149_product_master_tally.sql"));
    await fresh.exec("insert into products (id, name) values ('11111111-1111-1111-1111-111111111111','p'); insert into product_skus (product_id, sku_code) values ('11111111-1111-1111-1111-111111111111','s')");
    await expect(fresh.exec("delete from products")).rejects.toThrow(/foreign key/i);
    await fresh.exec(sqlOf("rollback/0149_product_master_tally.rollback.sql"));
    expect((await fresh.query("select to_regclass('product_tally_records') t")).rows).toEqual([{ t: null }]);
    await fresh.close();
  }, 60_000);
});
