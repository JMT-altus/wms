// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The Customer Master's duplicate badges, missing-data pills and summary cards, rendered with made-up customers.
// Actions are MOCKED; nothing touches a database.
const h = vi.hoisted(() => ({ mark: vi.fn(), undo: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/master-setup/customer-master" }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/app/(forms-module)/forms/client-kyc/actions", () => ({
  reactivateClients: vi.fn(), setClientsDormant: vi.fn(), saveClientChanges: vi.fn(), updateClientProducts: vi.fn(), bulkImportClients: vi.fn(),
  previewClientImport: vi.fn(), markNotDuplicate: h.mark, undoNotDuplicate: h.undo,
}));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ deleteMasterCustomer: vi.fn() }));
vi.mock("@/app/(forms-module)/forms/client-kyc/customer-manage-actions", () => ({ setCustomersActive: vi.fn(), checkCustomersForDelete: vi.fn(), deleteCustomersPermanently: vi.fn() }));

import { ClientMasterTable } from "@/components/forms/client-master-table";
import type { ClientBulkOptions } from "@/lib/forms/client-bulk-columns";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";

afterEach(cleanup);
beforeEach(() => {
  h.mark.mockReset();
  h.undo.mockReset();
});

const none: string[] = [];
const options = Object.fromEntries(
  ["salesPeople", "products", "customerTypes", "industryTypes", "gstRegistrationTypes", "states", "countries", "currencies", "paymentTerms", "freightCharges", "transporters", "quantityDeviations", "designations", "departments", "contactTypes", "addressTypes", "grades", "yesNo", "activeStatus"].map((k) => [k, none]),
) as unknown as ClientBulkOptions;

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const base: ClientMasterRow = {
  id: ID(0), name: "", code: null, grade: null, customerTypes: [], industryTypes: [], tags: [], products: [], salesRepId: null, salesRepName: null,
  gstin: null, exportClient: null, creditLimit: null, isActive: true, focusedView: false, dormantAt: null, createdAt: "2026-11-01T00:00:00Z", panNo: null,
  gstRegistrationType: null, msmeUdyamNo: null, tinNumber: null, website: null, testCertificateNeeded: false, tcsApplicable: false, state: null, creditDays: null,
  paymentTerms: null, freightCharges: null, transporter: null, quantityDeviation: null, iecNumber: null, currency: null, country: null, otherReferences: null,
  notes: null, reference: null, contactId: null, contactFirstName: null, contactLastName: null, contactNo: null, contactEmail: null,
  addressId: null, addressStreet: null, addressMoreLines: null, addressCity: null, addressPinCode: null, addressCountry: null,
  updatedAt: "2026-11-01T00:00:00.000Z", updatedByName: null,
};
const complete: Partial<ClientMasterRow> = {
  panNo: "AAAAA0000A", gstRegistrationType: "Regular", state: "Gujarat", creditDays: 0, contactFirstName: "Ravi", contactNo: "9000000000",
  contactEmail: "ravi@example.test", addressStreet: "1 Test Road", addressCity: "Surat", addressPinCode: "395001", salesRepId: "rep-1", salesRepName: "Made Up Rep",
};
const rows = (bGstin = "24 aaaaa0000a1z5"): ClientMasterRow[] => [
  { ...base, ...complete, id: ID(1), name: "Made Up Alpha Co", gstin: "24AAAAA0000A1Z5" },
  { ...base, ...complete, id: ID(2), name: "Made Up Beta Co", gstin: bGstin },
  { ...base, id: ID(3), name: "Made Up Steel Pvt Ltd" },
  { ...base, id: ID(4), name: "XXX Made Up Steel (Surat)" },
  { ...base, ...complete, id: ID(5), name: "Made Up Complete Co", gstin: "27BBBBB1111B1Z5" },
  { ...base, ...complete, id: ID(6), name: "Made Up Consumer", gstRegistrationType: "Consumer" },
  { ...base, id: ID(7), name: "Made Up Sleeping Co", dormantAt: "2026-10-01T00:00:00Z" },
];
const Page = ({ clients }: { clients: ClientMasterRow[] }) => (
  <ClientMasterTable clients={clients} salesPeople={[]} bulkOptions={options} title="Customer Master" csvName="customer-master" />
);

/** The number on a summary card. */
const card = (label: string) => {
  // The page behind an open dialog is hidden from the accessibility tree, hence hidden: true.
  const el = screen.getAllByRole("button", { hidden: true }).find((b) => b.getAttribute("aria-pressed") !== null && b.textContent!.startsWith(label))!;
  return { el, count: Number(el.textContent!.slice(label.length).replace(/,/g, "")) };
};
const companies = () => ["Made Up Alpha Co", "Made Up Beta Co", "Made Up Steel Pvt Ltd", "XXX Made Up Steel (Surat)", "Made Up Complete Co", "Made Up Consumer", "Made Up Sleeping Co"].filter((n) => screen.queryByText(n));

describe("summary cards", () => {
  it("count every customer at the chosen Status, and filter the table when clicked", () => {
    render(<Page clients={rows()} />);
    // The dormant customer is not counted: Status starts on "Not dormant".
    expect(card("Total customers").count).toBe(6);
    expect(card("Duplicate GSTIN").count).toBe(2);
    expect(card("Possible duplicate").count).toBe(2);
    // Steel Pvt Ltd and XXX Steel; the Consumer has none to give.
    expect(card("Missing GSTIN").count).toBe(2);
    expect(card("Incomplete").count).toBe(2);
    expect(card("Total customers").el.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(card("Duplicate GSTIN").el);
    expect(companies()).toEqual(["Made Up Alpha Co", "Made Up Beta Co"]);
    expect(card("Duplicate GSTIN").el.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(card("Missing GSTIN").el);
    expect(companies()).toEqual(["Made Up Steel Pvt Ltd", "XXX Made Up Steel (Surat)"]);
    fireEvent.click(card("Total customers").el);
    expect(companies()).toHaveLength(6);
  });
});

describe("badges and missing data", () => {
  it("shows the badges and N missing, and clears a badge once the GSTIN is corrected — without a reload", () => {
    const { rerender } = render(<Page clients={rows()} />);
    expect(screen.getAllByRole("button", { name: "Duplicate GSTIN" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Possible duplicate" })).toHaveLength(2);
    expect(screen.getAllByText("12 missing")).toHaveLength(2);
    expect(screen.getAllByText("Complete").length).toBeGreaterThanOrEqual(4);

    rerender(<Page clients={rows("27CCCCC2222C1Z5")} />);
    expect(screen.queryAllByRole("button", { name: "Duplicate GSTIN" })).toHaveLength(0);
    expect(card("Duplicate GSTIN").count).toBe(0);
  });

  it("compares a group side by side, marks it Not a duplicate, and undo flags it again", async () => {
    render(<Page clients={rows()} />);
    h.mark.mockResolvedValue({
      ok: true,
      review: { id: "r1", kind: "name", groupKey: "madeupsteel", memberIds: [ID(3), ID(4)], markedByName: "Made Up Checker", markedAt: "2026-12-20T00:00:00.000Z" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Possible duplicate" })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("button", { name: /Edit/ })).toHaveLength(2);
    expect(within(dialog).getByText("XXX Made Up Steel (Surat)")).toBeTruthy();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: /Not a duplicate/ }));
    });
    expect(h.mark).toHaveBeenCalledWith({ kind: "name", memberIds: [ID(3), ID(4)] });
    await waitFor(() => expect(card("Possible duplicate").count).toBe(0));
    expect(screen.getByRole("dialog").textContent).toContain("Marked not a duplicate by Made Up Checker");

    h.undo.mockResolvedValue({ ok: true, id: "r1" });
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Undo/ }));
    });
    expect(h.undo).toHaveBeenCalledWith("r1");
    await waitFor(() => expect(card("Possible duplicate").count).toBe(2));
  });
});
