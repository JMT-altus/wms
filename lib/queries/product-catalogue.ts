import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { importBatches, productCategories, productSkus, products, tallyStockCategories } from "@/db/schema";
import type { FlangeType } from "@/db/enums";
import { listCategories } from "./master-data";
import type { ProductFilters, SkuFilters } from "@/lib/products/filters";

export const PAGE_SIZE = 50;

/** `%` and `_` typed into a search box are letters, not wildcards. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

export async function getProductStats() {
  const [[p], [c], [s], [last]] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter (where ${products.isActive})::int`,
        brands: sql<number>`count(distinct lower(${products.brand}))::int`,
        missing: sql<number>`count(*) filter (where ${products.categoryId} is null or ${products.hsnCode} is null)::int`,
      })
      .from(products),
    db.select({ n: sql<number>`count(*)::int` }).from(productCategories),
    db.select({ n: sql<number>`count(*)::int` }).from(productSkus),
    db
      .select({ at: importBatches.createdAt, fileName: importBatches.fileName })
      .from(importBatches)
      .where(and(eq(importBatches.source, "tally"), eq(importBatches.target, "products"), eq(importBatches.status, "applied")))
      .orderBy(desc(importBatches.createdAt))
      .limit(1),
  ]);
  return {
    total: p!.total,
    active: p!.active,
    inactive: p!.total - p!.active,
    brands: p!.brands,
    missing: p!.missing,
    categories: c!.n,
    skus: s!.n,
    lastImport: last ? { at: last.at.toISOString(), fileName: last.fileName } : null,
  };
}
export type ProductStats = Awaited<ReturnType<typeof getProductStats>>;

/** A category and everything under it. */
async function withDescendants(id: string): Promise<string[]> {
  const all = await db.select({ id: productCategories.id, parentId: productCategories.parentId }).from(productCategories);
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of all) if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; }
  }
  return [...out];
}

async function productWhere(f: ProductFilters): Promise<SQL | undefined> {
  const where: (SQL | undefined)[] = [];
  if (f.q) {
    const t = like(f.q);
    where.push(
      or(
        ilike(products.name, t), ilike(products.code, t), ilike(products.tallyName, t), ilike(products.alias, t), ilike(products.mailingName, t),
        sql`exists (select 1 from product_skus s where s.product_id = ${products.id} and (s.sku_code ilike ${t} or s.tally_item_name ilike ${t}))`,
      ),
    );
  }
  if (f.category === "none") where.push(isNull(products.categoryId));
  else if (f.category) where.push(inArray(products.categoryId, await withDescendants(f.category)));
  if (f.stockCategory) where.push(eq(products.stockCategoryId, f.stockCategory));
  if (f.brand === "none") where.push(isNull(products.brand));
  else if (f.brand) where.push(eq(products.brand, f.brand));
  if (f.status) where.push(eq(products.isActive, f.status === "active"));
  if (f.flange) where.push(eq(products.flangeType, f.flange as FlangeType));
  if (f.hpMin !== null) where.push(sql`${products.hp} >= ${f.hpMin}`);
  if (f.hpMax !== null) where.push(sql`${products.hp} <= ${f.hpMax}`);
  if (f.missing === "category") where.push(isNull(products.categoryId));
  if (f.missing === "hsn") where.push(isNull(products.hsnCode));
  if (f.missing === "brand") where.push(isNull(products.brand));
  if (f.missing === "any") where.push(or(isNull(products.categoryId), isNull(products.hsnCode)));
  return and(...where);
}

const SORTS = {
  name: products.name,
  code: products.code,
  category: productCategories.name,
  brand: products.brand,
  hp: products.hp,
  newest: products.createdAt,
} as const;

const PRODUCT_COLUMNS = {
  id: products.id,
  name: products.name,
  code: products.code,
  categoryId: products.categoryId,
  categoryName: productCategories.name,
  stockCategoryName: tallyStockCategories.name,
  brand: products.brand,
  hp: products.hp,
  powerRating: products.powerRating,
  flangeType: products.flangeType,
  kvh: products.kvh,
  specification: products.specification,
  description: products.description,
  tallyName: products.tallyName,
  alias: products.alias,
  mailingName: products.mailingName,
  hsnCode: products.hsnCode,
  hsnDescription: products.hsnDescription,
  gstApplicable: products.gstApplicable,
  gstSupplyType: products.gstSupplyType,
  attributes: products.attributes,
  isActive: products.isActive,
  fromTally: sql<boolean>`${products.tallyGuid} is not null`,
};

const selectProducts = () =>
  db
    .select(PRODUCT_COLUMNS)
    .from(products)
    .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
    .leftJoin(tallyStockCategories, eq(tallyStockCategories.id, products.stockCategoryId));

export type CatalogueProduct = Awaited<ReturnType<typeof selectProducts>>[number];

function order(f: ProductFilters) {
  const col = SORTS[f.sort];
  return [f.dir === "desc" ? sql`${col} desc nulls last` : sql`${col} asc nulls last`, asc(products.name), asc(products.id)];
}

export async function searchProducts(f: ProductFilters, pageSize = PAGE_SIZE) {
  const where = await productWhere(f);
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(products).where(where)) as [{ n: number }];
  const pages = Math.max(1, Math.ceil(n / pageSize));
  const page = Math.min(f.page, pages);
  const rows = await selectProducts().where(where).orderBy(...order(f)).limit(pageSize).offset((page - 1) * pageSize);
  return { rows, total: n, page, pages };
}

/** Every match, for the export. */
export async function exportProducts(f: ProductFilters) {
  return selectProducts().where(await productWhere(f)).orderBy(...order(f)).limit(20000);
}

export async function getProduct(id: string) {
  const [row] = await selectProducts().where(eq(products.id, id)).limit(1);
  if (!row) return null;
  const skus = await db
    .select({ id: productSkus.id, skuCode: productSkus.skuCode, uom: productSkus.uom, listRate: productSkus.listRate, tallyItemName: productSkus.tallyItemName, isActive: productSkus.isActive })
    .from(productSkus)
    .where(eq(productSkus.productId, id))
    .orderBy(asc(productSkus.skuCode));
  return { ...row, skus };
}
export type ProductDetail = NonNullable<Awaited<ReturnType<typeof getProduct>>>;

export async function listBrands(): Promise<string[]> {
  const rows = await db.selectDistinct({ b: products.brand }).from(products).orderBy(asc(products.brand));
  return rows.map((r) => r.b).filter((b): b is string => !!b);
}

export async function listStockCategories() {
  return db.select({ id: tallyStockCategories.id, name: tallyStockCategories.name }).from(tallyStockCategories).orderBy(asc(tallyStockCategories.name));
}

export async function searchSkus(f: SkuFilters) {
  const t = like(f.q);
  const where = and(
    f.q ? or(ilike(productSkus.skuCode, t), ilike(productSkus.tallyItemName, t), ilike(products.name, t)) : undefined,
    f.status ? eq(productSkus.isActive, f.status === "active") : undefined,
  );
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(productSkus).innerJoin(products, eq(products.id, productSkus.productId)).where(where)) as [{ n: number }];
  const pages = Math.max(1, Math.ceil(n / PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const rows = await db
    .select({
      id: productSkus.id, skuCode: productSkus.skuCode, variantLabel: productSkus.variantLabel, uom: productSkus.uom,
      listRate: productSkus.listRate, tallyItemName: productSkus.tallyItemName, isActive: productSkus.isActive,
      productId: productSkus.productId, productName: products.name, categoryName: productCategories.name,
    })
    .from(productSkus)
    .innerJoin(products, eq(products.id, productSkus.productId))
    .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
    .where(where)
    .orderBy(asc(productSkus.skuCode))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return { rows, total: n, page, pages };
}

export async function productOptions(q: string) {
  return db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(q ? or(ilike(products.name, like(q)), ilike(products.code, like(q))) : undefined)
    .orderBy(asc(products.name))
    .limit(25);
}

export { listCategories };
