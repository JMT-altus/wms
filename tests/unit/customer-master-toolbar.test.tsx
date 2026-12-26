// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

// Customer Master's header and filter band (Admin & Master Setup → Customer Master, the shared DataTable in title mode).
// The page title is the global h1 size, so on a laptop-width screen the title, search and actions don't fit on one line:
// they used to be held on one line regardless, which pushed New client off the page, and the filter chips sat in a
// scrolling strip with no scrollbar that hid Status and GSTIN. Both now wrap inside their own row instead. jsdom has no
// layout, so this pins the structure that makes that so; the widths themselves were measured in a browser.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/master-setup/customer-master" }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/app/(forms-module)/forms/client-kyc/actions", () => ({
  reactivateClients: vi.fn(), setClientsDormant: vi.fn(), saveClientChanges: vi.fn(), updateClientProducts: vi.fn(), bulkImportClients: vi.fn(),
}));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ deleteMasterCustomer: vi.fn() }));
vi.mock("@/app/(forms-module)/forms/client-kyc/customer-manage-actions", () => ({ setCustomersActive: vi.fn(), checkCustomersForDelete: vi.fn(), deleteCustomersPermanently: vi.fn() }));

import { ClientMasterTable } from "@/components/forms/client-master-table";
import type { ClientBulkOptions } from "@/lib/forms/client-bulk-columns";

afterEach(cleanup);

const none: string[] = [];
const options = Object.fromEntries(
  ["salesPeople", "products", "customerTypes", "industryTypes", "gstRegistrationTypes", "states", "countries", "currencies", "paymentTerms", "freightCharges", "transporters", "quantityDeviations", "designations", "departments", "contactTypes", "addressTypes", "grades", "yesNo", "activeStatus"].map((k) => [k, none]),
) as unknown as ClientBulkOptions;
const client = {
  id: "c1", name: "Invented Tools Pvt Ltd", code: "10014", grade: null, customerTypes: [], industryTypes: [], tags: [], products: [], salesRepId: null, salesRepName: null,
  gstin: null, exportClient: null, creditLimit: null, isActive: true, focusedView: false, dormantAt: null, createdAt: "2026-11-01T00:00:00Z", panNo: null,
  gstRegistrationType: null, msmeUdyamNo: null, tinNumber: null, website: null, testCertificateNeeded: false, tcsApplicable: false, state: null, creditDays: null,
  paymentTerms: null, freightCharges: null, transporter: null, quantityDeviation: null, iecNumber: null, currency: null, country: null, otherReferences: null,
  notes: null, reference: null,
};
const page = () => render(<ClientMasterTable clients={[client as never]} salesPeople={[]} bulkOptions={options} title="Customer Master" csvName="customer-master" />);

describe("Customer Master toolbar", () => {
  it("the title row wraps: the actions move to a line of their own rather than off the page", () => {
    page();
    const title = screen.getByRole("heading", { level: 1, name: "Customer Master" });
    const row = title.parentElement!;
    expect(row.className).toMatch(/\bflex-wrap\b/);
    expect(row.className).not.toMatch(/flex-nowrap/);
    const actions = within(row).getByRole("button", { name: /New client/ }).parentElement!;
    expect(actions.className).toMatch(/\bml-auto\b/);
    expect(actions.className).toMatch(/\bflex-wrap\b/);
    expect(actions.className).toMatch(/\bmax-w-full\b/);
    expect(actions.className).not.toMatch(/shrink-0/);
    for (const name of [/Enter full screen/, /Bulk Import/, /New client/]) expect(within(row).getByRole("button", { name })).toBeTruthy();
  });

  it("every filter, Rows, Columns and the three exports are in the band, and nothing in it scrolls (no hidden chips)", () => {
    page();
    const band = screen.getByRole("heading", { level: 1 }).parentElement!.nextElementSibling as HTMLElement;
    expect(band.className).toMatch(/\bflex-wrap\b/);
    expect(band.querySelector(".no-scrollbar, .overflow-x-auto")).toBeNull();
    const text = band.textContent!;
    for (const label of ["Focused View", "Grade", "Sales Co-ordinator", "Customer Type", "Industry", "Trade", "Status", "GSTIN", "Rows", "Columns", "CSV", "Excel", "PDF"]) {
      expect(text, label).toContain(label);
    }
    expect(within(band).getByRole("combobox", { name: "Sort" })).toBeTruthy();
  });

  it("Excel and PDF are the band's own control style, beside CSV, and still export the saved register — separate from the import template", () => {
    page();
    const excel = screen.getByRole("link", { name: /Excel/ });
    const pdf = screen.getByRole("link", { name: /PDF/ });
    expect(excel.getAttribute("href")).toBe("/forms/client-kyc/export.xlsx");
    expect(pdf.getAttribute("href")).toBe("/forms/client-kyc/export.pdf");
    const csv = screen.getByRole("button", { name: /CSV/ });
    for (const el of [excel, pdf, csv]) {
      for (const cls of ["rounded-pill", "h-8", "text-[11.5px]", "px-2"]) expect(el.className.split(/\s+/), `${el.textContent} ${cls}`).toContain(cls);
    }
    // The blank template is Bulk Import's own download, not one of these exports.
    for (const el of [excel, pdf]) expect(el.getAttribute("href")).not.toMatch(/template/);
  });
});
