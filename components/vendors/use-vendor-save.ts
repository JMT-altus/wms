"use client";

import * as React from "react";
import { toast } from "sonner";
import type { VendorMasterRow } from "@/lib/queries/vendor-master";
import { saveVendorChanges } from "@/app/(masters)/master-setup/vendor-master/actions";
import type { EditValues } from "@/components/forms/kyc/record-edit-dialog";

export type VendorSaved =
  | { ok: true; row: VendorMasterRow | null }
  | { ok: false; error: string; conflict?: boolean; row?: VendorMasterRow | null };

/**
 * Save some fields of one vendor — the ones that changed, and only those — through `saveVendorChanges`. The Vendor
 * Master's Table, Grid and Edit dialog all save through this, as the Customer Master's screens do through
 * useCustomerSave: each field goes with the value it had when the person saw it, so another person's change in between
 * is refused with who and when, never quietly overwritten. One save per vendor at a time, in order; a second quick edit
 * of the same vendor is not refused over the first.
 */
export function useVendorSave(valuesOf: (row: VendorMasterRow) => EditValues, onRow?: (row: VendorMasterRow) => void) {
  const ownWrites = React.useRef(new Map<string, { at: string; values: EditValues }>());
  const queues = React.useRef(new Map<string, Promise<unknown>>());
  return React.useCallback(
    (row: VendorMasterRow, values: EditValues, baseFrom?: VendorMasterRow): Promise<VendorSaved> => {
      const run = async (): Promise<VendorSaved> => {
        const from = baseFrom ?? row;
        const seen = valuesOf(from);
        const mine = ownWrites.current.get(row.id);
        const ownNewer = mine !== undefined && mine.at > from.updatedAt;
        const base = Object.fromEntries(Object.keys(values).map((k) => [k, ownNewer && k in mine.values ? (mine.values[k] ?? null) : (seen[k] ?? null)]));
        const res = await saveVendorChanges({ id: row.id, changes: values, base });
        if (res.ok || res.row) {
          const fresh = res.row ?? null;
          if (fresh) {
            onRow?.(fresh);
            const now = valuesOf(fresh);
            const kept = Object.fromEntries(Object.entries(mine?.values ?? {}).filter(([k, v]) => now[k] === v));
            const wrote = res.ok ? Object.fromEntries(Object.keys(values).map((k) => [k, now[k] ?? ""])) : {};
            ownWrites.current.set(row.id, { at: fresh.updatedAt, values: { ...kept, ...wrote } });
          }
        }
        if (!res.ok) return { ok: false, error: res.error, conflict: res.conflict, row: res.row };
        for (const w of res.warnings) toast.warning(w);
        return { ok: true, row: res.row };
      };
      const before = queues.current.get(row.id) ?? Promise.resolve();
      const next = before.then(run, run);
      queues.current.set(
        row.id,
        next.catch(() => undefined),
      );
      return next;
    },
    [valuesOf, onRow],
  );
}
