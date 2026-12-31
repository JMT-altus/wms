"use client";

import * as React from "react";
import { toast } from "sonner";
import type { SkuRow } from "@/lib/queries/master-data";
import type { SkuFilters } from "@/lib/products/filters";
import { deleteSku } from "@/app/(masters)/master-setup/actions";
import { SkuForm } from "@/components/admin/master/products-manager";
import { Dash } from "@/components/admin/master/data-table";
import { confirmToast } from "@/lib/confirm";
import { CodeCell, StatusCell } from "../row-menu";
import { Chip, Empty, Pager, PrimaryButton, QuietButton, SearchBox, TD, TH, Table, useQuery } from "./ui";

export function SkusTab({ rows, total, page, pages, filters, canManage }: { rows: SkuRow[]; total: number; page: number; pages: number; filters: SkuFilters; canManage: boolean }) {
  const { set, loading, refresh } = useQuery();
  const [editing, setEditing] = React.useState<SkuRow | "new" | null>(null);
  const [pending, start] = React.useTransition();
  const search = React.useCallback((q: string) => set({ q }), [set]);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={filters.q} onSearch={search} label="Search SKU, Tally item or product" />
        <Chip label="Status" value={filters.status} onChange={(v) => set({ status: v })} options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
        {canManage && (
          <span className="ml-auto">
            <PrimaryButton onClick={() => setEditing("new")}>New SKU</PrimaryButton>
          </span>
        )}
      </div>
      <Table
        loading={loading}
        head={
          <>
            <TH>SKU code</TH>
            <TH>Product</TH>
            <TH>Category</TH>
            <TH>Tally item</TH>
            <TH>UOM</TH>
            <TH>List rate</TH>
            <TH>Status</TH>
            {canManage && <TH>Actions</TH>}
          </>
        }
      >
        {rows.length === 0 && <Empty span={8}>No SKUs match.</Empty>}
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-surface-soft">
            <TD>
              <CodeCell>{r.skuCode}</CodeCell>
            </TD>
            <TD className="whitespace-pre-wrap font-bold text-ink-strong">{r.productName}</TD>
            <TD>{r.categoryName ?? <Dash />}</TD>
            <TD className="whitespace-pre-wrap">{r.tallyItemName ?? <Dash />}</TD>
            <TD>{r.uom}</TD>
            <TD className="tabular-nums">{r.listRate ?? <Dash />}</TD>
            <TD>
              <StatusCell active={r.isActive} />
            </TD>
            {canManage && (
              <TD>
                <span className="flex gap-1.5">
                  <QuietButton onClick={() => setEditing(r)}>Edit</QuietButton>
                  <QuietButton
                    disabled={pending}
                    onClick={async () => {
                      if (!(await confirmToast({ message: `Delete SKU "${r.skuCode}"? A SKU from Tally, or one in use, is not deleted.`, confirmLabel: "Delete", danger: true }))) return;
                      start(async () => {
                        const res = await deleteSku(r.id);
                        if (res.ok) {
                          toast.success("SKU deleted");
                          refresh();
                        } else toast.error(res.error);
                      });
                    }}
                  >
                    Delete
                  </QuietButton>
                </span>
              </TD>
            )}
          </tr>
        ))}
      </Table>
      <Pager page={page} pages={pages} total={total} noun="SKUs" onPage={(p) => set({ page: String(p) })} />
      {editing && <SkuForm row={editing === "new" ? null : editing} onClose={() => { setEditing(null); refresh(); }} />}
    </>
  );
}
