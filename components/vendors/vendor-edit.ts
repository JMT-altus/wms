/**
 * The Vendor Master's editing, shared by the Table, the Grid and the Edit dialog: which fields are edited, how a row
 * reads as the strings and booleans they work in, and the checks made as values are typed (the server checks again).
 */
import type { VendorMasterRow } from "@/lib/queries/vendor-master";
import { GST_STATES } from "@/lib/masters/gstin";
import { asOptions, type EditField, type EditValues } from "@/components/forms/kyc/record-edit-dialog";
import { VENDOR_FIELDS, VENDOR_FIELD, canonicalValue, checkVendorValue, gstinNotExpected, type VendorField } from "@/lib/vendors/vendor-fields";
import { gstinKey } from "@/lib/vendors/vendor-keys";

/** Every main field a screen edits: all but Tally ID, which is how a re-import finds the vendor. */
export const EDITABLE_FIELDS: readonly VendorField[] = VENDOR_FIELDS.filter((f) => !f.readOnly);

/** A row as the edit screens hold it. */
export function vendorValues(r: VendorMasterRow): EditValues {
  const out: EditValues = {};
  const row = r as unknown as Record<string, unknown>;
  for (const f of EDITABLE_FIELDS) {
    const v = row[f.key];
    out[f.key] = f.kind === "bool" ? v !== false : v === null || v === undefined ? "" : String(v);
  }
  return out;
}

/** The fields whose value differs from where the edit started — all a save sends. */
export function changedValues(values: EditValues, from: EditValues): EditValues {
  const out: EditValues = {};
  for (const [k, v] of Object.entries(values)) if (v !== from[k]) out[k] = v;
  return out;
}

const SPAN: Record<string, 1 | 2 | 3 | 4> = { name: 4, notes: 4, mailingName: 2, line1: 4, line2: 4, line3: 2, line4: 2, line5: 2, emailCc: 4, website: 2 };

/** The Edit dialog's (and New vendor's) fields, in the catalogue's order. */
export function vendorEditFields(o: { gstTypes: readonly string[]; paymentTerms: readonly string[] }, opts: { withStatus?: boolean } = {}): EditField[] {
  return EDITABLE_FIELDS.filter((f) => opts.withStatus !== false || f.kind !== "bool").map((f): EditField => {
    const base = { key: f.key, label: f.key === "name" ? "Vendor name" : f.label, span: SPAN[f.key] ?? 2, maxLength: f.max };
    if (f.kind === "bool") return { ...base, type: "checkbox", placeholder: "Active" };
    if (f.kind === "int") return { ...base, type: "number", step: 15, placeholder: "0" };
    if (f.kind === "state") return { ...base, type: "select", options: asOptions(GST_STATES) };
    if (f.kind === "gstType") return { ...base, type: "select", options: asOptions(o.gstTypes) };
    if (f.key === "paymentTerms") return { ...base, type: "combo", options: asOptions(o.paymentTerms) };
    if (f.key === "notes") return { ...base, type: "textarea" };
    if (f.format === "email" || f.format === "emails") return { ...base, inputMode: "email" };
    if (f.key === "mobile" || f.key === "phone" || f.key === "fax") return { ...base, inputMode: "tel" };
    if (f.format === "pin") return { ...base, inputMode: "numeric" };
    return base;
  });
}

/**
 * As the dialog is typed in: a format problem in a field that was changed (blank always passes, except Vendor name),
 * GSTIN required for a new vendor unless Unregistered or Consumer, and a GSTIN another vendor has — a warning.
 */
export function checkVendorDialog(
  values: EditValues,
  opened: EditValues,
  ctx: { rows: readonly VendorMasterRow[]; selfId: string | null; gstTypes: readonly string[]; isNew: boolean },
): { errors: Record<string, string | null>; warnings: Record<string, string | null> } {
  const errors: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(values)) {
    if (k !== "name" && v === opened[k]) continue;
    const f = VENDOR_FIELD.get(k);
    if (!f) continue;
    errors[k] = checkVendorValue(f, canonicalValue(f, v), { country: String(values.country ?? "") || null, gstTypes: ctx.gstTypes });
  }
  if (ctx.isNew && !errors.gstin && !String(values.gstin ?? "").trim() && !gstinNotExpected(String(values.gstRegistrationType ?? ""))) {
    errors.gstin = "Required, unless the GST Registration Type is Unregistered or Consumer.";
  }
  const warnings: Record<string, string | null> = {};
  const key = gstinKey(String(values.gstin ?? ""));
  if (key) {
    const others = ctx.rows.filter((r) => r.id !== ctx.selfId && gstinKey(r.gstin) === key);
    if (others.length > 0) warnings.gstin = `Also on ${others.map((o) => (o.code ? `${o.name} (${o.code})` : o.name)).join(", ")}.${ctx.isNew ? " You will be asked to confirm." : " You can still save."}`;
  }
  return { errors, warnings };
}
