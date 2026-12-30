// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

// A task's company dropdown: every onboarded Customer Master company plus the WMS client list; names only.
// "+ Add new client" saves to the WMS list and never to the Customer Master.
const h = vi.hoisted(() => ({ rows: [] as { name: string }[], wheres: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/app/(app)/tasks/actions", () => ({ quickAddClient: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/db/retry", () => ({ withDbRetry: (_l: string, f: () => unknown) => f() }));
vi.mock("@/lib/db", () => ({
  db: { select: () => ({ from: () => ({ where: (w: unknown) => (h.wheres.push(w), { orderBy: async () => h.rows }) }) }) },
}));

import { listCustomerCompanyNames } from "@/lib/queries/clients";
import { ClientSelect } from "@/components/tasks/client-select";

afterEach(cleanup);

describe("company names for a task", () => {
  it("reads every onboarded Customer Master record, inactive and dormant included,, each name once, alphabetically", async () => {
    h.rows = [{ name: "beta Ltd" }, { name: "Acme " }, { name: "acme" }, { name: "" }];
    expect((await listCustomerCompanyNames()).map((n) => n.toLowerCase())).toEqual(["acme", "beta ltd"]);
    const q = new PgDialect().sqlToQuery(h.wheres[0] as SQL);
    expect(q.sql).toMatch(/"customer_masters"\."kyc_stage" = /);
    expect(q.sql).not.toMatch(/is_active|dormant_at/);
    expect(q.params).toEqual(["complete"]);
  });

  it("the picker lists names only, 100 at a time with more on scrolling, and still offers Add new client", () => {
    const names = Array.from({ length: 250 }, (_, i) => `Company ${String(i).padStart(3, "0")}`);
    const picked = vi.fn();
    render(<ClientSelect value="" onChange={picked} clients={names} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getAllByRole("option")).toHaveLength(101); // 100 names + the Add row
    expect(screen.getByText(/Showing 100 of 250/)).toBeTruthy();
    expect(screen.getByRole("option", { name: /Add new client/ })).toBeTruthy();
    // Scrolling to the bottom draws the rest, until every name is listed.
    for (let i = 0; i < 3; i++) fireEvent.scroll(screen.getByRole("listbox"));
    expect(screen.getAllByRole("option")).toHaveLength(251);
    expect(screen.getByRole("option", { name: "Company 249" })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Search clients…"), { target: { value: "Company 249" } });
    fireEvent.click(screen.getByRole("option", { name: "Company 249" }));
    expect(picked).toHaveBeenCalledWith("Company 249");
  });

  it("Add new client writes to the WMS client list only, never to the Customer Master", () => {
    const src = readFileSync(path.resolve(__dirname, "../..", "app/(app)/tasks/actions.ts"), "utf8");
    const body = src.slice(src.indexOf("export async function quickAddClient"));
    const fn = body.slice(0, body.search(/\r?\n}\r?\n/));
    expect(fn).toMatch(/\.insert\(clients\)/);
    expect(fn.match(/\.insert\(/g)).toHaveLength(1);
    expect(fn).not.toMatch(/customerMasters|customer_masters/);
  });
});
