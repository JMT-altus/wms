/** Product Master filters, read from the URL. Shared by the page, the export and the controls. */
export type Query = Record<string, string | string[] | undefined>;

const one = (q: Query, k: string) => String((Array.isArray(q[k]) ? q[k]![0] : q[k]) ?? "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOr = (v: string, ...extra: string[]) => (UUID.test(v) || extra.includes(v) ? v : "");
const oneOf = <T extends string>(v: string, list: readonly T[]): T | "" => ((list as readonly string[]).includes(v) ? (v as T) : "");
const num = (v: string) => (v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const page = (v: string) => Math.max(1, Math.floor(Number(v)) || 1);

export function productFilters(q: Query) {
  return {
    q: one(q, "q").slice(0, 100),
    category: idOr(one(q, "category"), "none"),
    stockCategory: idOr(one(q, "stockCategory")),
    brand: one(q, "brand").slice(0, 120),
    status: oneOf(one(q, "status"), ["active", "inactive"] as const),
    flange: oneOf(one(q, "flange"), ["with_flange", "without_flange", "not_applicable"] as const),
    hpMin: num(one(q, "hpMin")),
    hpMax: num(one(q, "hpMax")),
    missing: oneOf(one(q, "missing"), ["any", "category", "hsn", "brand"] as const),
    sort: oneOf(one(q, "sort"), ["name", "code", "category", "brand", "hp", "newest"] as const) || ("name" as const),
    dir: oneOf(one(q, "dir"), ["asc", "desc"] as const) || ("asc" as const),
    page: page(one(q, "page")),
  };
}
export type ProductFilters = ReturnType<typeof productFilters>;

export function skuFilters(q: Query) {
  return { q: one(q, "q").slice(0, 100), status: oneOf(one(q, "status"), ["active", "inactive"] as const), page: page(one(q, "page")) };
}
export type SkuFilters = ReturnType<typeof skuFilters>;

export const productTab = (q: Query) => oneOf(one(q, "tab"), ["products", "categories", "skus"] as const) || ("products" as const);
