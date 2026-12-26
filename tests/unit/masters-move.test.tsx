// @vitest-environment jsdom
import * as React from "react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// Customer Master and Vendor Master moved from Forms to Admin & Master Setup. Session, module access, queries and the
// big customer table are MOCKED; nothing touches a database. Invented data only.
const h = vi.hoisted(() => ({
  me: { id: "admin-1", isAdmin: true, isActive: true },
  forms: true,
  reads: [] as string[],
  table: null as null | Record<string, unknown>,
  /** Whether migration 0146 (the full Vendor Master) is applied. */
  v0146: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/master-setup/vendor-master" }));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireAdmin: async () => {
    if (!h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));
const denied = () => {
  throw new Error("NEXT_REDIRECT:/hub?denied=forms");
};
vi.mock("@/lib/auth/module-access", () => ({
  canAccessModule: async () => h.forms,
  requireModuleAccess: async () => (h.forms ? h.me : denied()),
}));
vi.mock("@/lib/auth/forms-access", () => ({ requireFormsViewer: async () => (h.forms ? { employeeId: h.me.id } : denied()) }));
vi.mock("@/lib/db/retry", () => ({ allWithDbRetry: async (jobs: [string, () => Promise<unknown>][]) => Promise.all(jobs.map(([, f]) => f())) }));
vi.mock("@/lib/queries/client-kyc", () => ({ listClientMasterRows: async () => (h.reads.push("customers"), [{ id: "c1" }]) }));
vi.mock("@/lib/queries/client-bulk-options", () => ({ listClientBulkOptions: async () => ({ options: { marker: "bulk" } }) }));
vi.mock("@/lib/queries/employees", () => ({ listEmployeeOptions: async () => [{ id: "e1", name: "Sales One" }] }));
vi.mock("@/lib/queries/customer-duplicate-reviews", () => ({ listDuplicateReviews: async () => [{ id: "r1", marker: "reviews" }] }));
vi.mock("@/components/forms/client-master-table", () => ({
  ClientMasterTable: (p: Record<string, unknown>) => {
    h.table = p;
    return <div data-testid="customer-table">{String(p.title)}</div>;
  },
}));
vi.mock("@/lib/queries/tally-ledger", () => {
  const vendor = { id: "11111111-1111-4111-8111-111111111111", name: "Vendor One", code: "V1", gstin: "27AAAAA0000A1Z5", panNo: null, phone: null, email: null, state: null, address: null, tallyGroup: null, creditPeriodDays: null, isActive: true, importBatchId: null, batchFileName: null, batch: null, documents: [], outstandingLines: 0, createdAt: new Date("2026-11-20T10:00:00Z") };
  return {
    VENDOR_SORTS: ["name", "code", "state", "createdAt"],
    listVendors: async () => (h.reads.push("vendors"), { storageReady: true, total: 120, rows: [vendor] }),
    batchOptions: async () => [{ id: "b1", createdAt: new Date("2026-11-20T10:00:00Z"), fileName: "vendors.xlsx", asOfDate: null }],
    getVendor: async (_v: unknown, id: string) => (id === vendor.id ? vendor : null),
  };
});

// The full Vendor Master (once migration 0146 is applied) is tested in tests/unit/vendor-screens.test.tsx and
// tests/integration/vendor-master.db.test.ts; here only which screen each address shows, and to whom.
vi.mock("@/lib/vendors/vendor-0146", () => ({ vendor0146: async () => h.v0146, NEEDS_0146: "Needs migration 0146." }));
vi.mock("@/components/vendors/vendor-loaders", () => ({
  Needs0146Note: () => <p>The new Vendor Master starts once migration 0146 is applied.</p>,
  loadVendorMaster: async ({ readOnly }: { readOnly: boolean }) => (h.reads.push(`full vendor master, readOnly ${readOnly}`), <div data-testid="full-vendor-master" />),
  loadVendorDetailsPage: async ({ id, readOnly }: { id: string; readOnly: boolean }) => {
    h.reads.push(`full vendor details, readOnly ${readOnly}`);
    return id === "11111111-1111-4111-8111-111111111111" ? { name: "Vendor One", code: "V00001", body: <div data-testid="full-vendor-details" /> } : null;
  },
}));

import MasterCustomers from "@/app/(masters)/master-setup/customer-master/page";
import MasterVendors from "@/app/(masters)/master-setup/vendor-master/page";
import MasterVendor from "@/app/(masters)/master-setup/vendor-master/[id]/page";
import FormsCustomers from "@/app/(forms-module)/forms/customer-master/page";
import FormsVendors from "@/app/(forms-module)/forms/vendor-master/page";
import FormsVendor from "@/app/(forms-module)/forms/vendor-master/[id]/page";
import { MasterSidebar } from "@/components/admin/master/master-sidebar";
import { navFor } from "@/components/forms/forms-sidebar";
import { recordHref, sectionForCategory } from "@/lib/tally/sections";

const ID = "11111111-1111-4111-8111-111111111111";
const sp = (o: Record<string, string> = {}) => Promise.resolve(o);
const redirectOf = async (p: () => unknown) => {
  try {
    await p();
  } catch (e) {
    return String((e as { digest?: string }).digest ?? (e as Error).message);
  }
  return null;
};
const links = () => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

beforeEach(() => {
  h.me = { id: "admin-1", isAdmin: true, isActive: true };
  h.forms = true;
  h.reads = [];
  h.table = null;
  h.v0146 = false;
});
afterEach(cleanup);

describe("navigation", () => {
  it("neither master is in the Forms rail, for anyone", () => {
    for (const [admin, tally] of [[true, true], [true, false], [false, true], [false, false]] as const) {
      expect(navFor(admin, tally).map((i) => i.label).filter((l) => l === "Customer Master" || l === "Vendor Master")).toEqual([]);
    }
  });

  it("both are in the Admin & Master Setup rail with the Forms module, and not without it", () => {
    render(<MasterSidebar adminName="Admin" forms />);
    expect(screen.getByRole("link", { name: /Customer Master/ }).getAttribute("href")).toBe("/master-setup/customer-master");
    expect(screen.getByRole("link", { name: /Vendor Master/ }).getAttribute("href")).toBe("/master-setup/vendor-master");
    expect(screen.getByRole("link", { name: /Vendor Master/ }).getAttribute("aria-current")).toBe("page");
    cleanup();
    render(<MasterSidebar adminName="Admin" />);
    expect(screen.queryByRole("link", { name: /Customer Master|Vendor Master/ })).toBeNull();
    expect(screen.getByRole("link", { name: /System Libraries/ })).toBeTruthy();
  });

  it("links from Tally imports go to Customer Master's new address; vendor links use the address that serves everyone", () => {
    expect(sectionForCategory("customer-master", null).href).toBe("/master-setup/customer-master");
    expect(recordHref("customer_masters", ID, { category: "customer-master", direction: null })).toBe("/master-setup/customer-master");
    expect(recordHref("vendor_masters", ID, { category: "vendor-master", direction: null })).toBe(`/forms/vendor-master/${ID}`);
  });
});

describe("Customer Master", () => {
  it("opens in Admin & Master Setup with the same table, data and export name", async () => {
    render(await MasterCustomers());
    expect(screen.getByTestId("customer-table").textContent).toBe("Customer Master");
    expect(h.table).toMatchObject({ title: "Customer Master", csvName: "customer-master", clients: [{ id: "c1" }], salesPeople: [{ id: "e1" }], bulkOptions: { marker: "bulk" }, duplicateReviews: [{ id: "r1" }] });
  });

  it("keeps its gate: the Forms module and admin, before any query", async () => {
    h.forms = false;
    await expect(MasterCustomers()).rejects.toThrow("denied=forms");
    h.forms = true;
    h.me = { id: "staff-1", isAdmin: false, isActive: true };
    await expect(MasterCustomers()).rejects.toThrow("Forbidden");
    expect(h.reads).toEqual([]);
  });

  it("the old Forms address forwards there", async () => {
    expect(await redirectOf(() => FormsCustomers())).toContain("/master-setup/customer-master");
  });
});

describe("Vendor Master", () => {
  it("in Admin & Master Setup, filters, sorting, pages and vendor links all stay there", async () => {
    render(await MasterVendors({ searchParams: sp() }));
    expect(screen.getByRole("search", { name: "Filters" }).getAttribute("action")).toBe("/master-setup/vendor-master");
    expect(screen.getByPlaceholderText("Name, code or GSTIN")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Vendor One" }).getAttribute("href")).toBe(`/master-setup/vendor-master/${ID}`);
    expect(links().filter((l) => l.includes("sort=")).every((l) => l.startsWith("/master-setup/vendor-master?"))).toBe(true);
    expect(links().filter((l) => l.includes("page=")).every((l) => l.startsWith("/master-setup/vendor-master?"))).toBe(true);
    expect(links().some((l) => l.startsWith("/forms/vendor-master"))).toBe(false);
  });

  it("one vendor opens there too, with a way back; an unknown id is not found", async () => {
    render(await MasterVendor({ params: Promise.resolve({ id: ID }) }));
    expect(screen.getByRole("heading", { name: "Vendor One" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Vendor Master/ }).getAttribute("href")).toBe("/master-setup/vendor-master");
    expect(await redirectOf(() => MasterVendor({ params: Promise.resolve({ id: "nope" }) }))).toMatch(/404/);
  });

  it("an admin at an old Forms address is sent there, keeping the filters", async () => {
    expect(await redirectOf(() => FormsVendors({ searchParams: sp({ q: "acme", batch: "b1" }) }))).toContain("/master-setup/vendor-master?q=acme&batch=b1");
    expect(await redirectOf(() => FormsVendors({ searchParams: sp() }))).toMatch(/;\/master-setup\/vendor-master;/);
    expect(await redirectOf(() => FormsVendor({ params: Promise.resolve({ id: ID }) }))).toContain(`/master-setup/vendor-master/${ID}`);
    expect(h.reads).toEqual([]);
  });

  it("a non-admin with Forms keeps the same read-only screen at the Forms address", async () => {
    h.me = { id: "staff-1", isAdmin: false, isActive: true };
    render(await FormsVendors({ searchParams: sp() }));
    expect(screen.getByRole("search", { name: "Filters" }).getAttribute("action")).toBe("/forms/vendor-master");
    expect(screen.getByRole("link", { name: "Vendor One" }).getAttribute("href")).toBe(`/forms/vendor-master/${ID}`);
    cleanup();
    render(await FormsVendor({ params: Promise.resolve({ id: ID }) }));
    expect(screen.getByRole("link", { name: /Vendor Master/ }).getAttribute("href")).toBe("/forms/vendor-master");
  });

  it("without the Forms module nobody sees vendors, at either address", async () => {
    h.forms = false;
    for (const p of [() => MasterVendors({ searchParams: sp() }), () => FormsVendors({ searchParams: sp() }), () => MasterVendor({ params: Promise.resolve({ id: ID }) }), () => FormsVendor({ params: Promise.resolve({ id: ID }) })]) {
      expect(await redirectOf(p)).toContain("denied=forms");
    }
    expect(h.reads).toEqual([]);
  });

  it("before migration 0146, Admin & Master Setup shows the list it always had, with a note", async () => {
    render(await MasterVendors({ searchParams: sp() }));
    expect(screen.getByText(/starts once migration 0146 is applied/)).toBeTruthy();
    expect(screen.queryByTestId("full-vendor-master")).toBeNull();
    expect(h.reads).toEqual(["vendors"]);
  });

  it("once migration 0146 is in: the full screen for admins, the view-only one at the Forms address, the same gates", async () => {
    h.v0146 = true;
    render(await MasterVendors({ searchParams: sp() }));
    expect(screen.getByTestId("full-vendor-master")).toBeTruthy();
    expect(screen.queryByText(/starts once migration 0146 is applied/)).toBeNull();
    cleanup();
    render(await MasterVendor({ params: Promise.resolve({ id: ID }) }));
    expect(screen.getByRole("heading", { name: "Vendor One" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Vendor Master/ }).getAttribute("href")).toBe("/master-setup/vendor-master");
    expect(await redirectOf(() => MasterVendor({ params: Promise.resolve({ id: "nope" }) }))).toMatch(/404/);
    expect(await redirectOf(() => FormsVendors({ searchParams: sp({ q: "acme" }) }))).toContain("/master-setup/vendor-master?q=acme");
    expect(h.reads).toEqual(["full vendor master, readOnly false", "full vendor details, readOnly false", "full vendor details, readOnly false"]);

    h.reads = [];
    cleanup();
    h.me = { id: "staff-1", isAdmin: false, isActive: true };
    render(await FormsVendors({ searchParams: sp() }));
    expect(screen.getByTestId("full-vendor-master")).toBeTruthy();
    cleanup();
    render(await FormsVendor({ params: Promise.resolve({ id: ID }) }));
    expect(screen.getByRole("link", { name: /Vendor Master/ }).getAttribute("href")).toBe("/forms/vendor-master");
    expect(h.reads).toEqual(["full vendor master, readOnly true", "full vendor details, readOnly true"]);
    await expect(MasterVendors({ searchParams: sp() })).rejects.toThrow("Forbidden");

    h.reads = [];
    h.forms = false;
    for (const p of [() => MasterVendors({ searchParams: sp() }), () => FormsVendors({ searchParams: sp() }), () => MasterVendor({ params: Promise.resolve({ id: ID }) }), () => FormsVendor({ params: Promise.resolve({ id: ID }) })]) {
      expect(await redirectOf(p)).toContain("denied=forms");
    }
    expect(h.reads).toEqual([]);
  });
});

describe("one implementation each", () => {
  it("the old pages only forward or share the one screen", () => {
    expect(read("app/(forms-module)/forms/customer-master/page.tsx")).not.toMatch(/ClientMasterTable|listClientMasterRows/);
    for (const f of ["app/(forms-module)/forms/vendor-master/page.tsx", "app/(masters)/master-setup/vendor-master/page.tsx"]) {
      expect(read(f), f).toContain("loadVendorMasterScreen(");
      expect(read(f), f).not.toMatch(/listVendors/);
    }
    // /master-setup/customers keeps its redirect in next.config.ts; no page was added under that older address.
    expect(existsSync(resolve(__dirname, "../..", "app/(masters)/master-setup/customers/page.tsx"))).toBe(false);
  });
});
