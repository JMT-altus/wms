"use client";

import * as React from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { CatalogueProduct } from "@/lib/queries/product-catalogue";
import type { ProductFilters } from "@/lib/products/filters";
import { FLANGE_TYPES, FLANGE_TYPE_LABELS } from "@/db/enums";
import { deleteMasterProduct, saveMasterProduct, setMasterProductActive } from "@/app/(masters-module)/masters/actions";
import { Dash } from "@/components/admin/master/data-table";
import { MasterGrid, type GridCol } from "@/components/admin/master/master-grid";
import { ViewSwitch, type MasterView } from "@/components/admin/master/view-switch";
import { ACTIVE_STATUS } from "@/lib/forms/client-bulk-columns";
import { confirmToast } from "@/lib/confirm";
import { CodeCell, StatusCell } from "../row-menu";
import { MASTERS_ACCENT, MASTERS_ACCENT_SOFT, MASTERS_GRADIENT } from "../theme";
import { BulkUpload } from "../bulk-upload";
import { ProductDialog } from "./product-dialog";
import { Chip, Empty, Pager, PrimaryButton, QuietButton, SearchBox, TD, TH, Table, useQuery } from "./ui";

export function ProductsTab({
  rows, total, page, pages, filters, categories, stockCategories, brands,
}: {
  rows: CatalogueProduct[];
  total: number;
  page: number;
  pages: number;
  filters: ProductFilters;
  categories: { id: string; label: string }[];
  stockCategories: { id: string; name: string }[];
  brands: string[];
}) {
  const { params, set, loading, refresh } = useQuery();
  const [editing, setEditing] = React.useState<string | "new" | null>(null);
  const [view, setView] = React.useState<MasterView>("table");
  const [pending, start] = React.useTransition();
  const search = React.useCallback((q: string) => set({ q }), [set]);
  const viewSwitch = <ViewSwitch view={view} onChange={setView} accent={MASTERS_GRADIENT} />;

  function act(run: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    start(async () => {
      const res = await run();
      if (res.ok) {
        toast.success(done);
        refresh();
      } else toast.error(res.error ?? "That didn't work.");
    });
  }

  if (view === "grid") {
    // A sheet over the rows on this page; only these four fields are written.
    const columns: GridCol<CatalogueProduct>[] = [
      { key: "name", label: "Name", width: 260, kind: "text", maxLength: 200, frozen: true, get: (r) => r.name },
      { key: "code", label: "Code", width: 180, kind: "text", maxLength: 60, get: (r) => r.code ?? "" },
      { key: "specification", label: "Specification", width: 420, kind: "text", maxLength: 2000, get: (r) => r.specification ?? "" },
      { key: "isActive", label: "Status", width: 150, kind: "select", options: ACTIVE_STATUS, get: (r) => (r.isActive ? "Active" : "Inactive") },
    ];
    return (
      <>
        <MasterGrid
          rows={rows}
          columns={columns}
          title="Product Master"
          primaryKey="name"
          primarySearchLabel="Search this page"
          accent={MASTERS_ACCENT}
          accentSoft={MASTERS_ACCENT_SOFT}
          toolbar={viewSwitch}
          noun="products"
          save={async (row, cells) => {
            const res = await saveMasterProduct(row.id, {
              name: cells.name ?? "",
              code: cells.code ?? "",
              specification: cells.specification ?? "",
              isActive: cells.isActive !== "Inactive",
            });
            if (!res.ok) return { ok: false as const, error: res.error };
            refresh();
            return { ok: true as const };
          }}
        />
        <Pager page={page} pages={pages} total={total} noun="products" onPage={(p) => set({ page: String(p) })} />
      </>
    );
  }

  const sortHead = (key: ProductFilters["sort"], label: string) => (
    <th className="px-3 py-2.5 font-bold whitespace-nowrap" aria-sort={filters.sort === key ? (filters.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={() => set({ sort: key, dir: filters.sort === key && filters.dir === "asc" ? "desc" : "asc" })}>
        {label}
        {filters.sort === key && (filters.dir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
      </button>
    </th>
  );
  const exportHref = `/api/product-master/export?${params.toString()}`;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={filters.q} onSearch={search} label="Search name, code, SKU or Tally item" />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {viewSwitch}
          <BulkUpload target="products" label="products" />
          <a href={exportHref} className="inline-flex h-9 items-center rounded-chip border border-hairline bg-surface-card px-3 text-[13px] font-semibold text-ink-soft">
            Export to Excel
          </a>
          <PrimaryButton onClick={() => setEditing("new")}>New Product</PrimaryButton>
        </span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <Chip label="Category" value={filters.category} onChange={(v) => set({ category: v })} options={[{ value: "none", label: "No category" }, ...categories.map((c) => ({ value: c.id, label: c.label }))]} />
        <Chip label="Stock category" value={filters.stockCategory} onChange={(v) => set({ stockCategory: v })} options={stockCategories.map((c) => ({ value: c.id, label: c.name }))} />
        <Chip label="Brand" value={filters.brand} onChange={(v) => set({ brand: v })} options={[{ value: "none", label: "No brand" }, ...brands.map((b) => ({ value: b, label: b }))]} />
        <Chip label="Status" value={filters.status} onChange={(v) => set({ status: v })} options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
        <Chip label="Flange" value={filters.flange} onChange={(v) => set({ flange: v })} options={FLANGE_TYPES.map((f) => ({ value: f, label: FLANGE_TYPE_LABELS[f] }))} />
        <Chip label="Missing" value={filters.missing} onChange={(v) => set({ missing: v })} options={[{ value: "any", label: "Category or HSN" }, { value: "category", label: "Category" }, { value: "hsn", label: "HSN code" }, { value: "brand", label: "Brand" }]} />
        {(["hpMin", "hpMax"] as const).map((k) => (
          <input
            key={`${k}-${filters[k] ?? ""}`}
            type="number"
            min={0}
            step="any"
            aria-label={k === "hpMin" ? "Minimum HP" : "Maximum HP"}
            placeholder={k === "hpMin" ? "HP from" : "HP to"}
            defaultValue={filters[k] ?? ""}
            onBlur={(e) => e.target.value !== String(filters[k] ?? "") && set({ [k]: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && set({ [k]: e.currentTarget.value })}
            className="h-8 w-24 rounded-pill border border-hairline bg-surface-card px-3 text-[12.5px]"
          />
        ))}
        {params.toString().replace(/(^|&)tab=[^&]*/, "") !== "" && (
          <QuietButton onClick={() => set({ q: null, category: null, stockCategory: null, brand: null, status: null, flange: null, missing: null, hpMin: null, hpMax: null })}>Clear filters</QuietButton>
        )}
      </div>

      <Table
        loading={loading}
        head={
          <>
            {sortHead("code", "Code")}
            {sortHead("name", "Name")}
            {sortHead("category", "Category")}
            {sortHead("brand", "Brand")}
            {sortHead("hp", "HP")}
            <TH>HSN</TH>
            <TH>Status</TH>
            <TH>Actions</TH>
          </>
        }
      >
        {rows.length === 0 && <Empty span={8}>No products match.</Empty>}
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-surface-soft">
            <TD>{r.code ? <CodeCell>{r.code}</CodeCell> : <Dash />}</TD>
            <TD>
              <button type="button" className="whitespace-pre-wrap text-left font-bold text-ink-strong hover:underline" onClick={() => setEditing(r.id)}>
                {r.name}
              </button>
            </TD>
            <TD>{r.categoryName ?? <Dash />}</TD>
            <TD>{r.brand ?? <Dash />}</TD>
            <TD className="tabular-nums">{r.hp ? Number(r.hp) : <Dash />}</TD>
            <TD className="tabular-nums">{r.hsnCode ?? <Dash />}</TD>
            <TD>
              <StatusCell active={r.isActive} />
            </TD>
            <TD>
              <span className="flex gap-1.5">
                <QuietButton onClick={() => setEditing(r.id)}>Edit</QuietButton>
                <QuietButton disabled={pending} onClick={() => act(() => setMasterProductActive(r.id, !r.isActive), r.isActive ? "Product deactivated." : "Product activated.")}>
                  {r.isActive ? "Deactivate" : "Activate"}
                </QuietButton>
                {!r.fromTally && (
                  <QuietButton
                    disabled={pending}
                    onClick={async () => {
                      if (await confirmToast({ message: `Delete "${r.name}"? This can't be undone. A product with SKUs, customers or orders is not deleted.`, confirmLabel: "Delete", danger: true }))
                        act(() => deleteMasterProduct(r.id), "Product deleted.");
                    }}
                  >
                    Delete
                  </QuietButton>
                )}
              </span>
            </TD>
          </tr>
        ))}
      </Table>
      <Pager page={page} pages={pages} total={total} noun="products" onPage={(p) => set({ page: String(p) })} />

      {editing !== null && (
        <ProductDialog
          id={editing === "new" ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
