// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSalesOrderDraft, readSalesOrderDraft, salesOrderDraftKey, saveSalesOrderDraft } from "@/lib/tally/sales-order-draft";
import { emptySalesOrder } from "@/lib/tally/sales-order-form";
import { logInAgainHref, sessionHasEnded } from "@/lib/auth/session-status";

// The Sales Order form's unsaved order, kept in this tab (lib/tally/sales-order-draft.ts), and the browser-side check
// of an ended session (lib/auth/session-status.ts). Invented data only.
beforeEach(() => window.sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("the unsaved order kept in this tab", () => {
  it("is kept per person, read back as it was, and cleared", () => {
    const key = salesOrderDraftKey("e1");
    expect(key).toBe("wms:so-form-draft:e1");
    const order = { ...emptySalesOrder(), customerName: "Alpha Traders", voucher: { ...emptySalesOrder().voucher, documentNo: "SO/9" } };
    saveSalesOrderDraft(key, order, new Date("2026-11-24T10:30:00Z"));
    expect(readSalesOrderDraft(key)).toEqual({ order, savedAt: "2026-11-24T10:30:00.000Z" });
    expect(readSalesOrderDraft(salesOrderDraftKey("e2"))).toBeNull();
    clearSalesOrderDraft(key);
    expect(readSalesOrderDraft(key)).toBeNull();
  });

  it("anything unreadable is no draft; one kept before a field existed gets the empty form's value for it", () => {
    const key = salesOrderDraftKey("e1");
    for (const bad of ["not json", "null", JSON.stringify({ order: { voucher: {} } }), JSON.stringify({ order: { voucher: "x", items: [], ledgers: [] } })]) {
      window.sessionStorage.setItem(key, bad);
      expect(readSalesOrderDraft(key), bad).toBeNull();
    }
    window.sessionStorage.setItem(key, JSON.stringify({ order: { voucher: { documentNo: "SO/OLD" }, items: [], ledgers: [] } }));
    const d = readSalesOrderDraft(key)!;
    expect(d.order.voucher.documentNo).toBe("SO/OLD");
    expect(d.order.additionalCosts).toEqual([]);
    expect(d.savedAt).toBe("");
  });

  it("storage that refuses (a private window) is no draft, and never an error", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => saveSalesOrderDraft("k", emptySalesOrder())).not.toThrow();
    expect(readSalesOrderDraft("k")).toBeNull();
  });
});

describe("has the session ended?", () => {
  const answer = (r: Partial<Response>) => vi.spyOn(globalThis, "fetch").mockResolvedValue({ type: "basic", status: 200, ok: true, redirected: false, url: "http://localhost/api/auth/status", ...r } as Response);

  it("yes only when the server says so: the middleware's redirect to log in, or 401", async () => {
    answer({ type: "opaqueredirect", status: 0, ok: false });
    expect(await sessionHasEnded()).toBe(true);
    answer({ status: 401, ok: false });
    expect(await sessionHasEnded()).toBe(true);
    answer({ redirected: true, url: "http://localhost/login?next=%2Fapi%2Fauth%2Fstatus" });
    expect(await sessionHasEnded()).toBe(true);
  });

  it("no when signed in, when the server can't tell (503), or when the network is down — those show their own failure", async () => {
    answer({});
    expect(await sessionHasEnded()).toBe(false);
    answer({ status: 503, ok: false });
    expect(await sessionHasEnded()).toBe(false);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await sessionHasEnded()).toBe(false);
  });

  it("logging in again comes back to this page", () => {
    window.history.pushState({}, "", "/forms/documents/sales-orders/import?x=1");
    expect(logInAgainHref()).toBe("/login?next=%2Fforms%2Fdocuments%2Fsales-orders%2Fimport%3Fx%3D1");
  });
});
