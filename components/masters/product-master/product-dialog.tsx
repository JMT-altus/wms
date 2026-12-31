"use client";

import * as React from "react";
import { toast } from "sonner";
import { FLANGE_TYPES, FLANGE_TYPE_LABELS } from "@/db/enums";
import type { ProductDetail } from "@/lib/queries/product-catalogue";
import { getMasterProduct, saveMasterProduct } from "@/app/(masters-module)/masters/actions";
import { CancelButton, Field, SaveButton, SelectInput, TextArea, TextInput, Toggle } from "@/components/admin/master/drawer";
import { MastersDialog } from "../masters-dialog";
import { MASTERS_GRADIENT } from "../theme";

const FORM_ID = "masters-product-form";
const TEXT_KEYS = ["name", "code", "categoryId", "brand", "hp", "powerRating", "flangeType", "kvh", "tallyName", "alias", "mailingName", "hsnCode", "specification", "description"] as const;
type Form = Record<(typeof TEXT_KEYS)[number], string>;

/** Product details and the one create/edit form. Every editable field is loaded before it can be saved. */
export function ProductDialog({ id, categories, onClose, onSaved }: { id: string | null; categories: { id: string; label: string }[]; onClose: () => void; onSaved: () => void }) {
  const [row, setRow] = React.useState<ProductDetail | null>(null);
  const [f, setF] = React.useState<Form | null>(id ? null : (Object.fromEntries(TEXT_KEYS.map((k) => [k, ""])) as Form));
  const [isActive, setIsActive] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const [pending, start] = React.useTransition();

  React.useEffect(() => {
    if (!id) return;
    let live = true;
    getMasterProduct(id)
      .then((r) => {
        if (!live) return;
        if (!r) return setFailed(true);
        setRow(r);
        setIsActive(r.isActive);
        setF(Object.fromEntries(TEXT_KEYS.map((k) => [k, r[k] === null ? "" : String(r[k])])) as Form);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => (p ? { ...p, [k]: e.target.value } : p));
  const text = (k: keyof Form, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} required={extra.required}>
      <TextInput value={f![k]} onChange={set(k)} {...extra} />
    </Field>
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    start(async () => {
      const res = await saveMasterProduct(id, { ...f, isActive });
      if (res.ok) {
        toast.success(id ? "Product updated." : "Product added.");
        onSaved();
      } else toast.error(res.error);
    });
  }

  const facts: [string, string | null | undefined][] = row
    ? [
        ["Tally stock category", row.stockCategoryName],
        ["HSN description", row.hsnDescription],
        ["GST", row.gstApplicable === null ? null : row.gstApplicable ? "Applicable" : "Not applicable"],
        ["GST supply type", row.gstSupplyType],
        ...Object.entries(row.attributes ?? {}).map(([k, v]) => [k, v] as [string, string]),
        ...row.skus.map((s) => [`SKU ${s.skuCode}`, [s.uom, s.listRate && `₹${s.listRate}`, s.isActive ? "Active" : "Inactive"].filter(Boolean).join(" · ")] as [string, string]),
      ]
    : [];

  return (
    <MastersDialog
      open
      width={820}
      title={id ? "Product details" : "New product"}
      subtitle={row?.fromTally ? "Imported from Tally. Values you change here are kept on the next import." : "Only the name is required."}
      onClose={onClose}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SaveButton pending={pending} accent={MASTERS_GRADIENT} form={FORM_ID}>
            {id ? "Save changes" : "Add product"}
          </SaveButton>
        </>
      }
    >
      {!f ? (
        <p className="py-8 text-center text-ink-subtle">{failed ? "Couldn't load this product." : "Loading…"}</p>
      ) : (
        <form id={FORM_ID} onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">{text("name", "Name", { required: true, maxLength: 200 })}</div>
          {text("code", "Code", { maxLength: 60 })}
          <Field label="Category">
            <SelectInput value={f.categoryId} onChange={set("categoryId")}>
              <option value="">— unassigned —</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          {text("brand", "Brand", { maxLength: 120 })}
          {text("hp", "HP", { type: "number", step: "0.01", min: 0 })}
          {text("powerRating", "Power rating", { maxLength: 60 })}
          <Field label="Flange type">
            <SelectInput value={f.flangeType} onChange={set("flangeType")}>
              <option value="">— not recorded —</option>
              {FLANGE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {FLANGE_TYPE_LABELS[t]}
                </option>
              ))}
            </SelectInput>
          </Field>
          {text("kvh", "KVH", { maxLength: 60 })}
          {text("hsnCode", "HSN code", { maxLength: 20 })}
          {text("tallyName", "Tally item name", { maxLength: 200 })}
          {text("alias", "Alias", { maxLength: 200 })}
          {text("mailingName", "Mailing name / part no.", { maxLength: 200 })}
          <div className="sm:col-span-2">
            <Field label="Specification">
              <TextArea rows={3} value={f.specification} onChange={set("specification")} maxLength={2000} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Description">
              <TextArea rows={2} value={f.description} onChange={set("description")} maxLength={2000} />
            </Field>
          </div>
          <Toggle checked={isActive} onChange={setIsActive} label="Active" />
          {facts.some(([, v]) => v) && (
            <dl className="sm:col-span-2 grid gap-x-4 gap-y-2 rounded-section border border-hairline px-4 py-3 text-[13px] sm:grid-cols-2">
              {facts
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle">{k}</dt>
                    <dd className="break-words text-ink-strong">{v}</dd>
                  </div>
                ))}
            </dl>
          )}
        </form>
      )}
    </MastersDialog>
  );
}
