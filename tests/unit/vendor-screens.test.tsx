// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

// The Vendor Master's screens in jsdom: the Bulk Import sheet draws only what is in view, and the view-only screen at
// /forms/vendor-master offers nothing that changes a vendor. Made-up vendors only; the server actions are stubs.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/forms/vendor-master" }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/app/(masters)/master-setup/vendor-master/actions", () => ({
  createVendor: vi.fn(),
  deleteVendors: vi.fn(),
  setVendorsActive: vi.fn(),
  saveVendorChanges: vi.fn(),
  saveVendorChild: vi.fn(),
  removeVendorChild: vi.fn(),
  getVendorDetails: vi.fn(),
  viewVendorDetails: vi.fn(),
  markVendorNotDuplicate: vi.fn(),
  undoVendorNotDuplicate: vi.fn(),
  getVendorImportContext: vi.fn(),
  startVendorImport: vi.fn(),
  importVendorRows: vi.fn(),
  finishVendorImport: vi.fn(),
}));

import { VendorSheet, columnWidth, type SheetColumn } from "@/components/vendors/vendor-sheet";
import { VendorMasterScreen } from "@/components/vendors/vendor-master-screen";
import { VENDOR_TALLY_HEADINGS } from "@/lib/vendors/tally-headings";
import type { VendorMasterRow } from "@/lib/queries/vendor-master";

afterEach(cleanup);

const H = VENDOR_TALLY_HEADINGS;
const NAME = H.indexOf("$Name");
const ALL: SheetColumn[] = H.map((heading, index) => ({ heading, index, width: columnWidth(heading) })).filter((c) => c.index !== NAME);
const bigRows = Array.from({ length: 5000 }, (_, i) => ({ rowNo: i + 2, cells: H.map((h, j) => (j === NAME ? `Made Up Vendor ${i}` : j % 7 === 0 ? `x${i}` : "")) }));

describe("Bulk Import sheet", () => {
  it("5,000 rows × 463 columns: only the cells in view are drawn, with Vendor name frozen", () => {
    const { container } = render(<VendorSheet rows={bigRows} columns={ALL} nameIndex={NAME} plannedByRow={new Map()} notesByRow={new Map()} onEdit={() => {}} />);
    const cells = container.querySelectorAll("[data-sheet-cell]").length;
    expect(cells).toBeGreaterThan(0);
    expect(cells).toBeLessThan(1500);
    expect(screen.getByText("$Name (Vendor name)")).toBeTruthy();
    expect(screen.getByText("Made Up Vendor 0")).toBeTruthy();
    expect(screen.queryByText("Made Up Vendor 4999")).toBeNull();
    const grid = screen.getByRole("grid");
    expect(grid.getAttribute("aria-rowcount")).toBe("5000");
    expect(grid.getAttribute("aria-colcount")).toBe(String(462 + 3));
  });

  it("“Show only columns with data” draws just those columns", () => {
    const withData = ALL.filter((c) => c.index % 7 === 0);
    render(<VendorSheet rows={bigRows.slice(0, 20)} columns={withData} nameIndex={NAME} plannedByRow={new Map()} notesByRow={new Map()} onEdit={() => {}} />);
    expect(screen.getByRole("grid").getAttribute("aria-colcount")).toBe(String(withData.length + 3));
  });
});

const vendor = (over: Partial<VendorMasterRow> = {}): VendorMasterRow => ({
  id: "00000000-0000-4000-8000-000000000001", name: "Made Up Supplies", code: "V00001", tallyGuid: null, gstin: null, otherGstin: null, gstRegistrationType: null,
  panNo: null, tinNo: null, msmeNo: null, state: "Gujarat", creditDays: 30, paymentTerms: null, tallyGroup: null, mailingName: null, alias: null, notes: null,
  website: null, isActive: true, contactName: "Ravi", mobile: null, phone: null, fax: null, email: null, emailCc: null, line1: null, line2: null, line3: null,
  line4: null, line5: null, city: null, pinCode: null, country: null, accountName: null, bankName: "Test Bank", accountNo: "••••••••2333", accountNoHidden: true,
  ifsc: null, contactCount: 1, addressCount: 0, bankCount: 1, tallyFieldCount: 0, batchKind: null, batchId: null, batchFile: null, batchAt: null,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", updatedByName: null, usedBy: 0, alsoCustomer: true, ...over,
});

describe("Vendor Master, view-only (/forms/vendor-master)", () => {
  it("offers no New vendor, Bulk Import, Template or inline editing; shows the vendor and its labels", () => {
    render(<VendorMasterScreen rows={[vendor()]} gstTypes={["Regular"]} paymentTerms={[]} readOnly />);
    expect(screen.getByText("Made Up Supplies")).toBeTruthy();
    expect(screen.getByTitle("A customer in the Customer Master has the same GSTIN").textContent).toBe("Also a customer");
    expect(screen.queryByRole("button", { name: /New vendor/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Bulk Import/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Template/i })).toBeNull();
    expect(document.querySelectorAll("input[type=text]").length).toBeLessThanOrEqual(1); // the search box only
  });

  it("the admin screen has New vendor, Bulk Import and Template", () => {
    render(<VendorMasterScreen rows={[vendor({ accountNo: "000111222333", accountNoHidden: false })]} gstTypes={["Regular"]} paymentTerms={[]} />);
    expect(screen.getAllByRole("button", { name: /New vendor/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Bulk Import/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Template/i })).toBeTruthy();
  });

  it("the cards count every vendor", () => {
    render(
      <VendorMasterScreen
        rows={[vendor(), vendor({ id: "00000000-0000-4000-8000-000000000002", name: "Made Up Supplies CR", code: "V00002" }), vendor({ id: "00000000-0000-4000-8000-000000000003", name: "Other Made Up", code: "V00003", gstRegistrationType: "Unregistered" })]}
        gstTypes={["Regular"]}
        paymentTerms={[]}
        readOnly
      />,
    );
    const card = (label: string) => [...document.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent?.startsWith(label))?.textContent ?? "";
    expect(card("Total vendors")).toContain("3");
    expect(card("Possible duplicate")).toContain("2");
    expect(card("GSTIN pending")).toContain("2");
  });
});

describe("Vendor Master Columns menu: Select all columns", () => {
  const columnsButton = () => screen.getByRole("button", { name: /^Columns/ });
  const selectAll = () => screen.getByRole("checkbox", { name: "Select all columns" });

  for (const readOnly of [true, false]) {
    it(`ticks every column, then unticks back to the default columns (${readOnly ? "view-only" : "admin"} screen)`, () => {
      render(<VendorMasterScreen rows={[vendor()]} gstTypes={["Regular"]} paymentTerms={[]} readOnly={readOnly} />);
      const start = columnsButton().textContent!.match(/(\d+)\/(\d+)/);
      expect(start).not.toBeNull(); // opens with some columns hidden
      const total = Number(start![2]);
      fireEvent.click(columnsButton());
      expect(selectAll().getAttribute("aria-checked")).toBe("mixed");
      expect(screen.queryByRole("button", { name: "Reset to default columns" })).toBeNull(); // already the defaults
      expect(screen.queryByRole("button", { name: "Show all columns" })).toBeNull();

      fireEvent.click(selectAll());
      expect(selectAll().getAttribute("aria-checked")).toBe("true");
      expect(columnsButton().textContent).not.toMatch(/\d+\/\d+/); // no count: all shown
      expect(screen.getAllByRole("columnheader").length).toBeGreaterThanOrEqual(total);
      for (const heading of ["Account No", "IFSC", "Imported on", "Last edited by", "Used by documents"]) {
        expect(screen.getAllByRole("columnheader").some((th) => th.textContent?.includes(heading))).toBe(true);
      }

      fireEvent.click(selectAll()); // untick: back to the defaults
      expect(columnsButton().textContent).toContain(`${start![1]}/${total}`);
      expect(selectAll().getAttribute("aria-checked")).toBe("mixed");

      fireEvent.click(screen.getByRole("button", { name: "IFSC" })); // one more column
      expect(columnsButton().textContent).toContain(`${Number(start![1]) + 1}/${total}`);
      fireEvent.click(screen.getByRole("button", { name: "Reset to default columns" }));
      expect(columnsButton().textContent).toContain(`${start![1]}/${total}`);
    });
  }
});
