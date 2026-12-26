// @vitest-environment jsdom
import * as React from "react";
import * as XLSX from "xlsx";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// Which columns the Bulk Import sheet and the Customer Master's Columns menu show. Actions are MOCKED, the customers
// are made up, and the uploaded workbook is built here in memory; nothing touches a database or a real file.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/master-setup/customer-master" }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/app/(forms-module)/forms/client-kyc/actions", () => ({
  reactivateClients: vi.fn(), setClientsDormant: vi.fn(), saveClientChanges: vi.fn(), updateClientProducts: vi.fn(), bulkImportClients: vi.fn(),
  previewClientImport: vi.fn(), markNotDuplicate: vi.fn(), undoNotDuplicate: vi.fn(),
}));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ deleteMasterCustomer: vi.fn() }));
vi.mock("@/app/(forms-module)/forms/client-kyc/customer-manage-actions", () => ({ setCustomersActive: vi.fn(), checkCustomersForDelete: vi.fn(), deleteCustomersPermanently: vi.fn() }));

import { ClientBulkImport } from "@/components/forms/client-bulk-import";
import { ClientMasterTable } from "@/components/forms/client-master-table";
import { CLIENT_BULK_COLUMNS, type ClientBulkOptions } from "@/lib/forms/client-bulk-columns";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";

afterEach(cleanup);

const none: string[] = [];
const options = Object.fromEntries(
  ["salesPeople", "products", "customerTypes", "industryTypes", "gstRegistrationTypes", "states", "countries", "currencies", "paymentTerms", "freightCharges", "transporters", "quantityDeviations", "designations", "departments", "contactTypes", "addressTypes", "grades", "yesNo", "activeStatus"].map((k) => [k, none]),
) as unknown as ClientBulkOptions;

const TEMPLATE_LABELS = CLIENT_BULK_COLUMNS.map((c) => c.label);
/** The sheet's column headings, left to right (the first header cell is the row numbers). */
const sheetHeadings = () =>
  screen
    .getAllByRole("columnheader")
    .slice(1)
    .map((th) => th.textContent!.replace(/\s*\*$/, "").trim());

async function openSheet() {
  render(<ClientBulkImport options={options} />);
  fireEvent.click(screen.getByRole("button", { name: "Bulk Import" }));
  await screen.findByText("Show only columns with data");
}

/** A template file: the 52 headings, and two made-up customers that fill only a few columns. */
function templateFile(): File {
  const at = (label: string) => TEMPLATE_LABELS.indexOf(label);
  const row = (values: Record<string, string>) => {
    const cells = TEMPLATE_LABELS.map(() => "");
    for (const [label, v] of Object.entries(values)) cells[at(label)] = v;
    return cells;
  };
  const ws = XLSX.utils.aoa_to_sheet([
    TEMPLATE_LABELS,
    row({ Company: "Made Up Alpha Co", GSTIN: "24AAAAA0000A1Z5" }),
    row({ Company: "Made Up Beta Co", "Credit Days": "30" }),
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Clients");
  const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new File([bytes], "made-up-customers.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

describe("the Bulk Import sheet", () => {
  it("has 52 template columns, Company first", () => {
    expect(TEMPLATE_LABELS).toHaveLength(52);
    expect(TEMPLATE_LABELS[0]).toBe("Company");
  });

  it("opens with all 52 template columns, in the template's order", async () => {
    await openSheet();
    expect(sheetHeadings()).toEqual(TEMPLATE_LABELS);
  });

  it("after an upload shows all 52 columns, empty ones included; the switch narrows the view and gives it back", async () => {
    await openSheet();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => {
      fireEvent.change(input, { target: { files: [templateFile()] } });
    });
    await waitFor(() => expect(screen.getByDisplayValue("Made Up Beta Co")).toBeTruthy());
    expect(sheetHeadings()).toEqual(TEMPLATE_LABELS);

    const toggle = screen.getByLabelText("Show only columns with data") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(sheetHeadings()).toEqual(["Company", "GSTIN", "Credit Days"]);
    // A view only: nothing was dropped.
    expect(screen.getByDisplayValue("24AAAAA0000A1Z5")).toBeTruthy();

    fireEvent.click(toggle);
    expect(sheetHeadings()).toEqual(TEMPLATE_LABELS);
  });

  it("keeps Company frozen while the sheet scrolls sideways", async () => {
    await openSheet();
    const company = screen.getAllByRole("columnheader")[1]!;
    expect(company.textContent).toMatch(/^Company/);
    expect(company.style.position).toBe("sticky");
    expect(company.style.left).toBe("52px");
    const firstCell = company.closest("table")!.querySelector("tbody tr")!.children[1] as HTMLElement;
    expect(firstCell.style.position).toBe("sticky");
    expect(firstCell.style.left).toBe("52px");
  });
});

describe("the Customer Master's Columns menu", () => {
  // Every column the table had before the bulk-import work (commit 0bbff7f), by its heading.
  const BEFORE = [
    "Company", "Client Code", "GSTIN", "Reference", "Sales Co-ordinator", "Grade", "Tags", "Customer Type", "Industry Type", "Product Types",
    "PAN / IT No", "MSME / Udyam No", "GST Registration Type", "State", "TIN No", "Test Certificate Needed", "Website", "TCS Applicable",
    "Payment Terms", "Freight Charges", "Credit Days", "Credit Limit", "Transporter", "Quantity Deviation", "Other References", "Client Notes",
    "Export", "IEC Code", "Currency", "Country", "Focused View", "Status", "Created",
  ];

  it("still lists every customer field it listed before", () => {
    const row = {
      id: "00000000-0000-4000-8000-000000000001", name: "Made Up Alpha Co", code: "C-001", grade: null, customerTypes: [], industryTypes: [], tags: [],
      products: [], salesRepId: null, salesRepName: null, gstin: null, exportClient: null, creditLimit: null, isActive: true, focusedView: false,
      dormantAt: null, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", updatedByName: null,
    } as unknown as ClientMasterRow;
    render(<ClientMasterTable clients={[row]} salesPeople={[]} bulkOptions={options} title="Customer Master" csvName="customer-master" />);
    fireEvent.click(screen.getByRole("button", { name: /^Columns/ }));
    const listed = screen.getAllByRole("button").map((b) => b.textContent!.trim());
    const missing = BEFORE.filter((label) => !listed.includes(label));
    expect(missing).toEqual([]);
  });

  it("Select all columns ticks every column, unticking goes back to the default columns, and Reset to default columns undoes a change", () => {
    const row = {
      id: "00000000-0000-4000-8000-000000000001", name: "Made Up Alpha Co", code: "C-001", grade: null, customerTypes: [], industryTypes: [], tags: [],
      products: [], salesRepId: null, salesRepName: null, gstin: null, exportClient: null, creditLimit: null, isActive: true, focusedView: false,
      dormantAt: null, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", updatedByName: null,
    } as unknown as ClientMasterRow;
    render(<ClientMasterTable clients={[row]} salesPeople={[]} bulkOptions={options} title="Customer Master" csvName="customer-master" />);
    const columnsButton = () => screen.getByRole("button", { name: /^Columns/ });
    const selectAll = () => screen.getByRole("checkbox", { name: "Select all columns" });
    const start = columnsButton().textContent!.match(/(\d+)\/(\d+)/);
    expect(start).not.toBeNull(); // opens with some columns hidden
    fireEvent.click(columnsButton());
    expect(selectAll().getAttribute("aria-checked")).toBe("mixed");
    expect(screen.queryByRole("button", { name: "Show all columns" })).toBeNull(); // the old link that only went back to the defaults
    expect(screen.queryByRole("button", { name: "Reset to default columns" })).toBeNull(); // already the defaults

    fireEvent.click(selectAll());
    expect(selectAll().getAttribute("aria-checked")).toBe("true");
    expect(columnsButton().textContent).not.toMatch(/\d+\/\d+/); // no count: all shown
    expect(screen.getAllByRole("columnheader").some((th) => th.textContent?.includes("Reference"))).toBe(true);

    fireEvent.click(selectAll()); // untick: back to the defaults
    expect(columnsButton().textContent).toContain(`${start![1]}/${start![2]}`);

    fireEvent.click(screen.getByRole("button", { name: "Reference" })); // one more column
    expect(columnsButton().textContent).toContain(`${Number(start![1]) + 1}/${start![2]}`);
    fireEvent.click(screen.getByRole("button", { name: "Reset to default columns" }));
    expect(columnsButton().textContent).toContain(`${start![1]}/${start![2]}`);
  });
});
