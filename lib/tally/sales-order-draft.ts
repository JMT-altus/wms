import { emptySalesOrder, type SoFormOrder } from "./sales-order-form";

/**
 * The Sales Order form's unsaved order (Forms → Sales Orders → Import → Enter an order), kept in THIS browser tab so
 * that a session ending while it is being filled — or a reload — doesn't lose it: it is restored when the form opens
 * again after logging back in, and removed once the order is imported or discarded.
 *
 * sessionStorage only: it never leaves the tab and is gone when the tab is closed. Keyed by the signed-in employee, so
 * someone else signing in on the same tab never sees it. Every read and write is guarded — storage can be unavailable
 * (a private window, blocked site data) and the form then simply works without a draft.
 */
export const salesOrderDraftKey = (employeeId: string) => `wms:so-form-draft:${employeeId}`;

export interface SalesOrderDraft {
  order: SoFormOrder;
  /** ISO time it was last kept. */
  savedAt: string;
}

export function readSalesOrderDraft(key: string): SalesOrderDraft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as { order?: Partial<SoFormOrder>; savedAt?: unknown } | null;
    const o = d?.order;
    if (!o || typeof o !== "object" || typeof o.voucher !== "object" || o.voucher === null || !Array.isArray(o.items) || !Array.isArray(o.ledgers)) return null;
    // A draft kept before a field was added to the form still opens: anything it lacks is the empty form's.
    return { order: { ...emptySalesOrder(), ...o } as SoFormOrder, savedAt: typeof d!.savedAt === "string" ? d!.savedAt : "" };
  } catch {
    return null;
  }
}

export function saveSalesOrderDraft(key: string, order: SoFormOrder, now: Date = new Date()) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: now.toISOString(), order }));
  } catch {
    // No storage: the form works without a draft.
  }
}

export function clearSalesOrderDraft(key: string) {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}
