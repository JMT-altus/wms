"use client";

import * as React from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { CategoryRow } from "@/lib/queries/master-data";
import { deleteCategory } from "@/app/(masters)/master-setup/actions";
import { CategoryForm, indentedCategories } from "@/components/admin/master/products-manager";
import { confirmToast } from "@/lib/confirm";
import { StatusCell } from "../row-menu";
import { Empty, PrimaryButton, QuietButton, TD, TH, Table, useQuery } from "./ui";

export function CategoriesTab({ categories, canManage }: { categories: CategoryRow[]; canManage: boolean }) {
  const { set, refresh } = useQuery();
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState<CategoryRow | "new" | null>(null);
  const [pending, start] = React.useTransition();

  const children = React.useMemo(() => {
    const m = new Map<string | null, CategoryRow[]>();
    for (const c of categories) m.set(c.parentId, [...(m.get(c.parentId) ?? []), c]);
    return m;
  }, [categories]);

  /** Products in a category and everything under it. */
  const totals = React.useMemo(() => {
    const m = new Map<string, number>();
    const sum = (c: CategoryRow, depth: number): number => {
      const n = c.productCount + (depth > 10 ? 0 : (children.get(c.id) ?? []).reduce((a, k) => a + sum(k, depth + 1), 0));
      m.set(c.id, n);
      return n;
    };
    for (const c of children.get(null) ?? []) sum(c, 0);
    return m;
  }, [children]);

  const visible: { c: CategoryRow; depth: number }[] = [];
  const term = search.trim().toLowerCase();
  const walk = (parent: string | null, depth: number) => {
    if (depth > 10) return;
    for (const c of children.get(parent) ?? []) {
      if (!term || c.name.toLowerCase().includes(term)) visible.push({ c, depth });
      if (term || open.has(c.id)) walk(c.id, depth + 1);
    }
  };
  walk(null, 0);

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search categories" placeholder="Search categories" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 w-full sm:w-80 rounded-chip border border-hairline bg-surface-card px-3 text-[14px]" />
        <QuietButton onClick={() => setOpen(new Set(categories.map((c) => c.id)))}>Expand all</QuietButton>
        <QuietButton onClick={() => setOpen(new Set())}>Collapse all</QuietButton>
        {canManage && (
          <span className="ml-auto">
            <PrimaryButton onClick={() => setEditing("new")}>New Category</PrimaryButton>
          </span>
        )}
      </div>
      <Table
        head={
          <>
            <TH>Category</TH>
            <TH>Products here</TH>
            <TH>Including sub-categories</TH>
            <TH>Status</TH>
            {canManage && <TH>Actions</TH>}
          </>
        }
      >
        {visible.length === 0 && <Empty span={5}>No categories.</Empty>}
        {visible.map(({ c, depth }) => {
          const has = (children.get(c.id) ?? []).length > 0;
          return (
            <tr key={c.id} className="hover:bg-surface-soft">
              <TD>
                <span className="flex items-center gap-1.5" style={{ paddingLeft: depth * 22 }}>
                  {has ? (
                    <button type="button" aria-label={`${open.has(c.id) ? "Collapse" : "Expand"} ${c.name}`} aria-expanded={!!term || open.has(c.id)} onClick={() => toggle(c.id)}>
                      {term || open.has(c.id) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    </button>
                  ) : (
                    <span style={{ width: 15 }} />
                  )}
                  <strong className="text-ink-strong">{c.name}</strong>
                </span>
              </TD>
              <TD className="tabular-nums">{c.productCount}</TD>
              <TD className="tabular-nums">
                <button type="button" className="underline underline-offset-2" onClick={() => set({ tab: "products", category: c.id, q: null })}>
                  {totals.get(c.id) ?? 0}
                </button>
              </TD>
              <TD>
                <StatusCell active={c.isActive} />
              </TD>
              {canManage && (
                <TD>
                  <span className="flex gap-1.5">
                    <QuietButton onClick={() => setEditing(c)}>Edit</QuietButton>
                    <QuietButton
                      disabled={pending}
                      onClick={async () => {
                        if (!(await confirmToast({ message: `Delete "${c.name}"? Only an empty, hand-made category can be deleted.`, confirmLabel: "Delete", danger: true }))) return;
                        start(async () => {
                          const res = await deleteCategory(c.id);
                          if (res.ok) {
                            toast.success("Category deleted");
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
          );
        })}
      </Table>
      {editing && <CategoryForm row={editing === "new" ? null : editing} catOptions={indentedCategories(categories)} onClose={() => { setEditing(null); refresh(); }} />}
    </>
  );
}
