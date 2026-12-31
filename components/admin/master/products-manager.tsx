"use client";
import * as React from "react";
import { toast } from "sonner";
import type { CategoryRow, SkuRow } from "@/lib/queries/master-data";
import { saveCategory, saveSku } from "@/app/(masters)/master-setup/actions";
import { searchProductOptions } from "@/app/(masters-module)/masters/actions";
import { indentedCategories } from "@/components/masters/product-master/category-options";
import { CancelButton, Drawer, Field, SaveButton, SelectInput, TextArea, TextInput, Toggle } from "./drawer";

export { indentedCategories };

/** The Category and SKU forms of the Product Master. */

export function CategoryForm({
  row,
  catOptions,
  onClose,
}: {
  row: CategoryRow | null;
  catOptions: { id: string; label: string }[];
  onClose: () => void;
}) {
  const [name, setName] = React.useState(row?.name ?? "");
  const [code, setCode] = React.useState(row?.code ?? "");
  const [parentId, setParentId] = React.useState(row?.parentId ?? "");
  const [description, setDescription] = React.useState(row?.description ?? "");
  const [sortOrder, setSortOrder] = React.useState(row?.sortOrder ?? 100);
  const [isActive, setIsActive] = React.useState(row?.isActive ?? true);
  const [pending, start] = React.useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveCategory(row?.id ?? null, {
        name,
        code,
        parentId,
        description,
        sortOrder,
        isActive,
      });
      if (res.ok) {
        toast.success(row ? "Category updated" : "Category created");
        onClose();
      } else toast.error(res.error);
    });
  }

  return (
    <Drawer
      open
      title={row ? "Edit category" : "New category"}
      subtitle="Categories nest — put HP ratings under a motor type."
      onClose={onClose}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SaveButton pending={pending} />
        </>
      }
    >
      <form id="cat-form" onSubmit={submit} className="grid gap-4">
        <Field label="Name" required>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Three-Phase Motor" />
        </Field>
        <Field label="Code" hint="Optional short code. Must be unique.">
          <TextInput value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. TPM" />
        </Field>
        <Field label="Parent category" hint="Leave blank for a top-level category.">
          <SelectInput value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">— none (top level) —</option>
            {catOptions
              .filter((c) => c.id !== row?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
          </SelectInput>
        </Field>
        <Field label="Description">
          <TextArea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Sort order">
          <TextInput
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
          />
        </Field>
        <Toggle checked={isActive} onChange={setIsActive} label="Active — shows in pickers" />
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

export function SkuForm({ row, onClose }: { row: SkuRow | null; onClose: () => void }) {
  // Thousands of products don't fit in one list: the options are searched on the server.
  const [search, setSearch] = React.useState("");
  const [options, setOptions] = React.useState<{ id: string; name: string }[]>([]);
  React.useEffect(() => {
    let live = true;
    const t = setTimeout(() => searchProductOptions(search).then((r) => live && setOptions(r)), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [search]);
  const [f, setF] = React.useState({
    productId: row?.productId ?? "",
    skuCode: row?.skuCode ?? "",
    variantLabel: row?.variantLabel ?? "",
    uom: row?.uom ?? "Nos",
    listRate: row?.listRate ?? "",
    tallyItemName: row?.tallyItemName ?? "",
    isActive: row?.isActive ?? true,
  });
  const [pending, start] = React.useTransition();
  const set = (k: keyof typeof f, v: unknown) => setF((p) => ({ ...p, [k]: v }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveSku(row?.id ?? null, f);
      if (res.ok) {
        toast.success(row ? "SKU updated" : "SKU created");
        onClose();
      } else toast.error(res.error);
    });
  }

  return (
    <Drawer
      open
      title={row ? "Edit SKU" : "New SKU"}
      subtitle="SKU codes are unique across the catalogue, case-insensitively."
      onClose={onClose}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SaveButton pending={pending} />
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Find product" hint="Type part of its name or code.">
          <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products" />
        </Field>
        <Field label="Product" required>
          <SelectInput value={f.productId} onChange={(e) => set("productId", e.target.value)} required>
            <option value="">— pick a product —</option>
            {row && !options.some((p) => p.id === row.productId) && <option value={row.productId}>{row.productName}</option>}
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="SKU / Item code" required>
          <TextInput value={f.skuCode} onChange={(e) => set("skuCode", e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Variant label">
            <TextInput value={f.variantLabel} onChange={(e) => set("variantLabel", e.target.value)} />
          </Field>
          <Field label="UOM">
            <TextInput value={f.uom} onChange={(e) => set("uom", e.target.value)} />
          </Field>
          <Field label="List rate">
            <TextInput type="number" step="0.01" value={f.listRate} onChange={(e) => set("listRate", e.target.value)} />
          </Field>
          <Field label="Tally item name">
            <TextInput value={f.tallyItemName} onChange={(e) => set("tallyItemName", e.target.value)} />
          </Field>
        </div>
        <Toggle checked={f.isActive} onChange={(v) => set("isActive", v)} label="Active" />
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}
