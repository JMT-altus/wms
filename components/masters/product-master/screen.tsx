import Link from "next/link";
import type { Route } from "next";
import { indentedCategories } from "./category-options";
import { productFilters, productTab, skuFilters, type Query } from "@/lib/products/filters";
import { getProductStats, listBrands, listCategories, listStockCategories, searchProducts, searchSkus, type ProductStats } from "@/lib/queries/product-catalogue";
import { ProductsTab } from "./products-tab";
import { CategoriesTab } from "./categories-tab";
import { SkusTab } from "./skus-tab";
import { TallyImport } from "./tally-import-dialog";

/**
 * Product Master: the one screen behind /masters/products and
 * /master-setup/products. Only the open tab's data is read, a page at a time.
 */
export async function ProductMasterScreen({ query, isAdmin, path }: { query: Query; isAdmin: boolean; path: string }) {
  const tab = productTab(query);
  const [stats, categories] = await Promise.all([getProductStats(), listCategories()]);

  let body: React.ReactNode;
  if (tab === "categories") body = <CategoriesTab categories={categories} canManage={isAdmin} />;
  else if (tab === "skus") {
    const filters = skuFilters(query);
    body = <SkusTab {...await searchSkus(filters)} filters={filters} canManage={isAdmin} />;
  } else {
    const filters = productFilters(query);
    const [result, brands, stockCategories] = await Promise.all([searchProducts(filters), listBrands(), listStockCategories()]);
    body = <ProductsTab {...result} filters={filters} categories={indentedCategories(categories)} stockCategories={stockCategories} brands={brands} />;
  }

  const tabs: [typeof tab, string][] = [
    ["products", `Products · ${stats.total}`],
    ["categories", `Categories · ${stats.categories}`],
    ["skus", `SKUs · ${stats.skus}`],
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] font-bold text-ink-strong">Product Master</h1>
        {isAdmin && <TallyImport />}
      </div>
      <Overview stats={stats} path={path} />
      <nav className="mb-4 flex flex-wrap items-center gap-1.5" aria-label="Product Master sections">
        {tabs.map(([id, label]) => (
          <Link
            key={id}
            href={(id === "products" ? path : `${path}?tab=${id}`) as Route}
            aria-current={tab === id ? "page" : undefined}
            className="rounded-pill px-4 py-2.5 text-[14px] font-bold"
            style={
              tab === id
                ? { background: "var(--color-ink-strong)", color: "#fff" }
                : { background: "var(--color-surface-card)", color: "var(--color-ink-muted)", border: "1px solid var(--color-hairline)" }
            }
          >
            {label}
          </Link>
        ))}
      </nav>
      {body}
    </div>
  );
}

function Overview({ stats, path }: { stats: ProductStats; path: string }) {
  const date = stats.lastImport
    ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(stats.lastImport.at))
    : "Never";
  const cards: { label: string; value: string; href?: string }[] = [
    { label: "Total products", value: String(stats.total), href: path },
    { label: "Active", value: String(stats.active), href: `${path}?status=active` },
    { label: "Inactive", value: String(stats.inactive), href: `${path}?status=inactive` },
    { label: "Categories", value: String(stats.categories), href: `${path}?tab=categories` },
    { label: "SKUs", value: String(stats.skus), href: `${path}?tab=skus` },
    { label: "Brands", value: String(stats.brands) },
    { label: "Missing category or HSN", value: String(stats.missing), href: `${path}?missing=any` },
    { label: "Last Tally import", value: date },
  ];
  return (
    <div className="mb-5 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
      {cards.map((c) => {
        const inner = (
          <>
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-subtle">{c.label}</div>
            <div className={`mt-1 font-bold tabular-nums text-ink-strong ${c.label === "Last Tally import" ? "text-[13px]" : "text-[20px]"}`}>{c.value}</div>
          </>
        );
        const cls = "block rounded-section border border-hairline bg-surface-card px-3 py-2.5";
        return c.href ? (
          <Link key={c.label} href={c.href as Route} className={cls}>
            {inner}
          </Link>
        ) : (
          <div key={c.label} className={cls}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
