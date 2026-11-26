import { describe, expect, it, vi } from "vitest";

// Before migration 0142, Category A's screens say plainly what isn't available; the technical reason goes to the server
// log, once per process (lib/queries/incentive-calc-a.ts). The database is a stub answering the existence check.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));

import { A_REVIEWS_NOT_READY, aSafeguardsReady } from "@/lib/queries/incentive-calc-a";

const stub = (ok: boolean) => ({ execute: async () => [{ ok }] }) as never;

describe("Category A safeguards (0142) not in the database", () => {
  it("logs the missing migration once for the server, and tells people only what they can do", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await aSafeguardsReady(stub(false))).toBe(false);
    expect(await aSafeguardsReady(stub(false))).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/migration 0142 \(incentive_calc_a_reviews, incentive_calc_negative_decisions\) isn't applied/);
    expect(A_REVIEWS_NOT_READY).toBe("Acknowledging held items isn't available yet, so nothing was recorded. Resolve the item at its source (Forms, or the calculation's inputs) and recalculate.");
    expect(A_REVIEWS_NOT_READY).not.toMatch(/0142|database update|migration/i);
    warn.mockRestore();
  });

  it("says nothing once the tables are there", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await aSafeguardsReady(stub(true))).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
