/** What still points at a product or SKU. A referenced record is deactivated, never deleted. */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

const rows = <T>(r: unknown): T[] => (Array.isArray(r) ? r : (r as { rows: T[] }).rows) as T[];
const count = async (q: ReturnType<typeof sql>) => Number(rows<{ n: number }>(await db.execute(q))[0]?.n ?? 0);

/** Sales Order (and other Tally document) lines store the product and SKU ids inside `lines`. */
async function documentLines(key: "productId" | "skuId", id: string): Promise<number> {
  if (!(await count(sql`select count(*)::int n from pg_tables where schemaname = 'public' and tablename = 'tally_documents'`))) return 0;
  return count(sql`select count(*)::int n from tally_documents where lines @> ${JSON.stringify([{ [key]: id }])}::jsonb`);
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export async function productBlockers(id: string): Promise<string[]> {
  const [tally, skus, customers, docs] = await Promise.all([
    count(sql`select count(*)::int n from products where id = ${id} and tally_guid is not null`),
    count(sql`select count(*)::int n from product_skus where product_id = ${id}`),
    count(sql`select count(*)::int n from customer_product_map where product_id = ${id}`),
    documentLines("productId", id),
  ]);
  return [
    tally ? "it came from Tally" : "",
    skus ? `it has ${plural(skus, "SKU")}` : "",
    customers ? `it is linked to ${plural(customers, "customer record")}` : "",
    docs ? `it is on ${plural(docs, "order or document")}` : "",
  ].filter(Boolean);
}

export async function skuBlockers(id: string): Promise<string[]> {
  const [tally, customers, docs] = await Promise.all([
    count(sql`select count(*)::int n from product_skus where id = ${id} and tally_guid is not null`),
    count(sql`select count(*)::int n from customer_product_map where sku_id = ${id}`),
    documentLines("skuId", id),
  ]);
  return [
    tally ? "it came from Tally" : "",
    customers ? `it is linked to ${plural(customers, "customer record")}` : "",
    docs ? `it is on ${plural(docs, "order or document")}` : "",
  ].filter(Boolean);
}

export async function categoryBlockers(id: string): Promise<string[]> {
  const [tally, items, children, mapped] = await Promise.all([
    count(sql`select count(*)::int n from product_categories where id = ${id} and tally_guid is not null`),
    count(sql`select count(*)::int n from products where category_id = ${id}`),
    count(sql`select count(*)::int n from product_categories where parent_id = ${id}`),
    count(sql`select count(*)::int n from customer_product_map where category_id = ${id}`),
  ]);
  return [
    tally ? "it came from Tally" : "",
    items ? `it holds ${plural(items, "product")}` : "",
    children ? `it has ${plural(children, "sub-category").replace("categorys", "categories")}` : "",
    mapped ? `it is linked to ${plural(mapped, "customer record")}` : "",
  ].filter(Boolean);
}

export const cannotDelete = (name: string, why: string[]) =>
  `This ${name} can't be deleted because ${why.join(", ")}. Set it to Inactive instead.`;

export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.cause?.code ?? e?.code;
}

/** A sentence a person can act on; the database's own text is logged, never shown. */
export function friendlyDbError(err: unknown, label: string): string {
  const code = pgCode(err);
  if (code === "23505") return `That ${label} is already in use.`;
  if (code === "23503") return "A selected record no longer exists, or this one is still in use.";
  console.error("[product-master]", err);
  return "Could not save. Please try again.";
}
