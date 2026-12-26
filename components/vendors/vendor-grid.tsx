"use client";

import * as React from "react";
import type { VendorMasterRow } from "@/lib/queries/vendor-master";
import { MasterGrid, type GridCol } from "@/components/admin/master/master-grid";
import type { SaveResult } from "@/components/admin/master/inline-edit";
import { KYC_ACCENT, KYC_ACCENT_SOFT } from "@/components/forms/kyc/fields";
import { GST_STATES } from "@/lib/masters/gstin";
import type { EditValues } from "@/components/forms/kyc/record-edit-dialog";
import { EDITABLE_FIELDS, changedValues, vendorValues } from "./vendor-edit";

/**
 * The Vendor Master as an editable sheet: every main field a column, Vendor name frozen, the primary contact, address
 * and bank account included. A row saves only the cells that changed (useVendorSave on the screen). Contacts,
 * addresses and bank accounts beyond the primary ones, and the other Tally fields, are edited in Vendor details.
 */
export function VendorGrid({
  rows,
  gstTypes,
  paymentTerms,
  toolbar,
  saveChanges,
}: {
  rows: VendorMasterRow[];
  gstTypes: readonly string[];
  paymentTerms: readonly string[];
  toolbar: React.ReactNode;
  saveChanges: (row: VendorMasterRow, changes: EditValues) => Promise<SaveResult>;
}) {
  const columns = React.useMemo<GridCol<VendorMasterRow>[]>(() => {
    const cols: GridCol<VendorMasterRow>[] = [];
    for (const f of EDITABLE_FIELDS) {
      if (f.kind === "bool") continue;
      const get = (r: VendorMasterRow) => String(vendorValues(r)[f.key] ?? "");
      const base = { key: f.key, label: f.key === "name" ? "Vendor" : f.label, width: f.key === "name" ? 240 : f.max > 250 ? 220 : 150, maxLength: f.max, get };
      if (f.key === "name") cols.push({ ...base, kind: "text", frozen: true }, { key: "code", label: "Vendor Code", width: 110, kind: "text", readOnly: true, mono: true, get: (r) => r.code ?? "" });
      else if (f.kind === "int") cols.push({ ...base, kind: "number", numericOnly: true });
      else if (f.kind === "state") cols.push({ ...base, kind: "select", options: GST_STATES });
      else if (f.kind === "gstType") cols.push({ ...base, kind: "select", options: gstTypes });
      else if (f.key === "paymentTerms") cols.push({ ...base, kind: "select", options: paymentTerms, freeText: true });
      else cols.push({ ...base, kind: "text" });
    }
    cols.push({ key: "status", label: "Status", width: 100, kind: "text", readOnly: true, get: (r) => (r.isActive ? "Active" : "Inactive") });
    return cols;
  }, [gstTypes, paymentTerms]);

  return (
    <MasterGrid
      rows={rows}
      columns={columns}
      title="Vendor Master"
      primaryKey="name"
      primarySearchLabel="Search vendor"
      accent={KYC_ACCENT}
      accentSoft={KYC_ACCENT_SOFT}
      toolbar={toolbar}
      noun="vendors"
      pageSize={100}
      columnPicker
      save={(row, cells) => {
        const from = vendorValues(row);
        const typed: EditValues = {};
        for (const [k, v] of Object.entries(cells)) if (k in from) typed[k] = v;
        const changes = changedValues(typed, from);
        if (Object.keys(changes).length === 0) return Promise.resolve({ ok: true });
        return saveChanges(row, changes);
      }}
    />
  );
}
