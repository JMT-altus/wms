"use client";

import * as React from "react";
import { toast } from "sonner";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";
import { saveClientChanges } from "@/app/(forms-module)/forms/client-kyc/actions";
import type { EditValues } from "./kyc/record-edit-dialog";

/** What a save answered, for a cell, a sheet row or the Edit dialog. */
export type Saved =
  | { ok: true; row: ClientMasterRow | null }
  | { ok: false; error: string; conflict?: boolean; row?: ClientMasterRow | null };

/**
 * Save some fields of one customer — the ones that changed, and only those —
 * through `saveClientChanges`. Shared by every screen that edits a customer
 * (the Customer Master's Table, dialog and Grid, and the Credit Limit sheet).
 *
 * Saving the whole customer as the screen last loaded it quietly put back
 * every other field someone had changed since. Now each field goes with the
 * value it had when the person saw it (its base): the server refuses one that
 * someone else changed meanwhile, naming who, and the row comes back fresh
 * either way.
 *
 * One save per customer at a time, in order: two quick edits of one row
 * queue. A field's base is what the person was looking at — the row the edit
 * started from — unless this screen's own earlier save wrote that field
 * since, in which case it is what that save wrote. So a second quick edit is
 * not refused over the first, yet another person's change in between is
 * still caught, never quietly overwritten.
 *
 * `valuesOf` reads a row as the screen holds its values (the dialog's, or the
 * sheet's cells); `onRow` receives every fresh row the server sends back.
 */
export function useCustomerSave(
  valuesOf: (row: ClientMasterRow) => EditValues,
  onRow?: (row: ClientMasterRow) => void,
) {
  const ownWrites = React.useRef(new Map<string, { at: string; values: EditValues }>());
  const queues = React.useRef(new Map<string, Promise<unknown>>());
  return React.useCallback(
    (row: ClientMasterRow, values: EditValues, baseFrom?: ClientMasterRow): Promise<Saved> => {
      const run = async (): Promise<Saved> => {
        const from = baseFrom ?? row;
        const seen = valuesOf(from);
        const mine = ownWrites.current.get(row.id);
        const ownNewer = mine !== undefined && mine.at > from.updatedAt;
        const base = Object.fromEntries(
          Object.keys(values).map((k) => [
            k,
            ownNewer && k in mine.values ? (mine.values[k] ?? null) : (seen[k] ?? null),
          ]),
        );
        const res = await saveClientChanges({ id: row.id, changes: values, base });
        if (res.row) {
          onRow?.(res.row);
          const fresh = valuesOf(res.row);
          // Still ours: an earlier write nobody has changed since, and this one.
          const kept = Object.fromEntries(
            Object.entries(mine?.values ?? {}).filter(([k, v]) => fresh[k] === v),
          );
          const wrote = res.ok ? Object.fromEntries(Object.keys(values).map((k) => [k, fresh[k] ?? ""])) : {};
          ownWrites.current.set(row.id, { at: res.row.updatedAt, values: { ...kept, ...wrote } });
        }
        if (!res.ok) return { ok: false, error: res.error, conflict: res.conflict, row: res.row };
        for (const w of res.warnings) toast.warning(w);
        return { ok: true, row: res.row };
      };
      const before = queues.current.get(row.id) ?? Promise.resolve();
      const next = before.then(run, run);
      queues.current.set(row.id, next.catch(() => undefined));
      return next;
    },
    [valuesOf, onRow],
  );
}
