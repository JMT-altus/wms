// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// Customer Master: Deactivate / Activate and Delete permanently in the filter band, and the selection rules they use
// (the header box ticks this page; "Select all N matching customers" ticks the rest; a new search clears the ticks).
// The server actions are stand-ins here: what they do to the database is tests/integration/customer-manage.db.test.ts.
// Every customer is made up.
const h = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: h.refresh }), usePathname: () => "/master-setup/customer-master" }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/app/(forms-module)/forms/client-kyc/actions", () => ({
  reactivateClients: vi.fn(), setClientsDormant: vi.fn(), saveClientChanges: vi.fn(), updateClientProducts: vi.fn(), bulkImportClients: vi.fn(),
}));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ deleteMasterCustomer: vi.fn() }));
vi.mock("@/app/(forms-module)/forms/client-kyc/customer-manage-actions", () => ({
  setCustomersActive: vi.fn(),
  checkCustomersForDelete: vi.fn(),
  deleteCustomersPermanently: vi.fn(),
}));

import { toast } from "sonner";
import { ClientMasterTable } from "@/components/forms/client-master-table";
import * as manage from "@/app/(forms-module)/forms/client-kyc/customer-manage-actions";
import type { ClientBulkOptions } from "@/lib/forms/client-bulk-columns";

const setActive = vi.mocked(manage.setCustomersActive);
const check = vi.mocked(manage.checkCustomersForDelete);
const del = vi.mocked(manage.deleteCustomersPermanently);

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

const none: string[] = [];
const options = Object.fromEntries(
  ["salesPeople", "products", "customerTypes", "industryTypes", "gstRegistrationTypes", "states", "countries", "currencies", "paymentTerms", "freightCharges", "transporters", "quantityDeviations", "designations", "departments", "contactTypes", "addressTypes", "grades", "yesNo", "activeStatus"].map((k) => [k, none]),
) as unknown as ClientBulkOptions;

function client(n: number, extra: Record<string, unknown> = {}) {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id, name: `Made Up Co ${String(n).padStart(2, "0")}`, code: String(10000 + n), grade: null, customerTypes: [], industryTypes: [], tags: [], products: [], salesRepId: null,
    salesRepName: null, gstin: null, exportClient: null, creditLimit: null, isActive: true, focusedView: false, dormantAt: null, createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00.000Z", updatedByName: null, panNo: null, gstRegistrationType: null, msmeUdyamNo: null, tinNumber: null, website: null,
    testCertificateNeeded: false, tcsApplicable: false, state: null, creditDays: null, paymentTerms: null, freightCharges: null, transporter: null,
    quantityDeviation: null, iecNumber: null, currency: null, country: null, otherReferences: null, notes: null, reference: null,
    contactFirstName: null, contactLastName: null, contactNo: null, contactEmail: null, addressStreet: null, addressCity: null, addressPinCode: null, addressCountry: null,
    ...extra,
  };
}
type Row = ReturnType<typeof client>;
const page = (rows: Row[], canManage = true) =>
  render(<ClientMasterTable clients={rows as never} salesPeople={[]} bulkOptions={options} title="Customer Master" csvName="customer-master" canManage={canManage} />);

const deactivate = () => screen.getByRole("button", { name: /^(Deactivate|Activate)( \(\d+\))?$/ });
const deleteButton = () => screen.getByRole("button", { name: /^Delete permanently/ });
const tick = (name: string) => fireEvent.click(within(screen.getByText(name).closest("tr")!).getByRole("checkbox", { name: "Select row" }));
const table = () => within(screen.getByRole("table"));
const total = () => screen.getByRole("button", { name: /Total customers/ }).textContent!.replace("Total customers", "");
const checked = (r: Row, reasons: string[] = []) => ({ id: r.id, name: r.name, code: r.code, gstin: r.gstin, isActive: r.isActive, reasons });
const ok = (changed: Row[], extra: Partial<{ unchanged: number; missing: number }> = {}) => ({
  ok: true as const,
  changed: changed.map((r) => ({ id: r.id, name: r.name, code: r.code, gstin: r.gstin })),
  unchanged: extra.unchanged ?? 0,
  missing: extra.missing ?? 0,
  updatedAt: "2026-12-26T10:00:00.000Z",
});

describe("who sees the buttons", () => {
  it("a non-admin: no Deactivate or Delete permanently, no Delete in the selection bar, and the Edit dialog's Active box is greyed", () => {
    const a = client(1);
    page([a], false);
    expect(screen.queryByRole("button", { name: /Deactivate|Delete permanently/ })).toBeNull();
    tick(a.name);
    const bar = screen.getByText("selected").parentElement!;
    expect(within(bar).queryByRole("button", { name: /^Delete$/ })).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: /^Edit$/ }));
    const dialog = screen.getByRole("dialog");
    const box = within(dialog).getByText("Only admins can change this").parentElement!.querySelector("input[type=checkbox]") as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(true);
  });

  it("an admin: both buttons always in the band beside CSV, Excel and PDF, disabled until something is ticked", () => {
    page([client(1)]);
    const band = screen.getByRole("link", { name: /PDF/ }).parentElement!;
    expect(within(band).getByRole("button", { name: /^Deactivate$/ })).toBeTruthy();
    expect(within(band).getByRole("button", { name: /^Delete permanently$/ })).toBeTruthy();
    for (const b of [deactivate(), deleteButton()]) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
      expect(b.getAttribute("title")).toBe("Select customers first");
    }
    expect(deleteButton().getAttribute("style")).toMatch(/--color-red/);
  });

  it("the selection bar keeps Export, Set Dormant and Edit, and no longer has Delete", () => {
    const a = client(1);
    page([a]);
    tick(a.name);
    const bar = screen.getByText("selected").parentElement!;
    expect(within(bar).getByRole("button", { name: /Export selected/ })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: /Set Dormant/ })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: /^Delete$/ })).toBeNull();
  });
});

describe("Deactivate / Activate", () => {
  it("one ticked: shows the count, confirms with the name, and the row turns Inactive without a reload", async () => {
    const [a, b] = [client(1), client(2)];
    page([a, b]);
    tick(a.name);
    expect(deactivate().textContent).toBe("Deactivate (1)");
    fireEvent.click(deactivate());
    const dialog = screen.getByRole("dialog", { name: "Deactivate customers" });
    expect(dialog.textContent).toContain("Deactivate 1 customer?");
    expect(dialog.textContent).toContain(`${a.name} (${a.code})`);
    expect(dialog.textContent).toContain("No data is removed");
    setActive.mockResolvedValueOnce(ok([a]));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate 1 customer" }));
    });
    expect(setActive).toHaveBeenCalledWith({ ids: [a.id], active: false });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(screen.getByText(a.name).closest("tr")!).getByText("Inactive")).toBeTruthy();
    expect(within(screen.getByText(b.name).closest("tr")!).queryByText("Inactive")).toBeNull();
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith("1 customer deactivated.");
    expect(h.refresh).toHaveBeenCalled();
    // The selection is cleared, so both buttons are back to waiting for a tick.
    expect(deactivate().textContent).toBe("Deactivate");
    expect(total()).toBe("2");
  });

  it("many ticked: all of them, in one call", async () => {
    const rows = [client(1), client(2), client(3)];
    page(rows);
    for (const r of rows) tick(r.name);
    expect(deactivate().textContent).toBe("Deactivate (3)");
    fireEvent.click(deactivate());
    setActive.mockResolvedValueOnce(ok(rows));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Deactivate 3 customers" }));
    });
    expect(setActive).toHaveBeenCalledWith({ ids: rows.map((r) => r.id), active: false });
    expect(table().getAllByText("Inactive")).toHaveLength(3);
  });

  it("mixed active and inactive: changes only the active ones, and says how many are left alone", async () => {
    const [a, b, c] = [client(1), client(2), client(3, { isActive: false })];
    page([a, b, c]);
    for (const r of [a, b, c]) tick(r.name);
    expect(deactivate().textContent).toBe("Deactivate (3)");
    fireEvent.click(deactivate());
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Deactivate 2 customers?");
    expect(dialog.textContent).toContain("1 of the 3 ticked is already inactive and will not be changed");
    setActive.mockResolvedValueOnce(ok([a, b]));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate 2 customers" }));
    });
    expect(setActive).toHaveBeenCalledWith({ ids: [a.id, b.id], active: false });
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith("2 customers deactivated. 1 was already inactive and left as they were.");
  });

  it("all ticked inactive: the button becomes Activate", async () => {
    const [a, b] = [client(1, { isActive: false }), client(2, { isActive: false })];
    page([a, b]);
    tick(a.name);
    tick(b.name);
    expect(deactivate().textContent).toBe("Activate (2)");
    fireEvent.click(deactivate());
    setActive.mockResolvedValueOnce(ok([a, b]));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Activate 2 customers" }));
    });
    expect(setActive).toHaveBeenCalledWith({ ids: [a.id, b.id], active: true });
    expect(table().queryAllByText("Inactive")).toHaveLength(0);
  });

  it("a refusal from the server is shown and nothing changes on screen", async () => {
    const a = client(1);
    page([a]);
    tick(a.name);
    fireEvent.click(deactivate());
    setActive.mockResolvedValueOnce({ ok: false, error: "Only admins can deactivate or delete customers." });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Deactivate 1 customer" }));
    });
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Only admins can deactivate or delete customers.");
    expect(table().queryByText("Inactive")).toBeNull();
  });
});

describe("Delete permanently", () => {

  it("checks on the server, shows the two lists, needs DELETE typed, then deletes only the free ones and reports", async () => {
    const [free, linked, other] = [client(1), client(2), client(3)];
    page([free, linked, other]);
    expect(total()).toBe("3");
    tick(free.name);
    tick(linked.name);
    expect(deleteButton().textContent).toBe("Delete permanently (2)");
    check.mockResolvedValueOnce({ ok: true, deletable: [checked(free)], blocked: [checked(linked, ["Same name found in tasks (2)", "KYC attachments (1)"])], missing: [] });
    await act(async () => {
      fireEvent.click(deleteButton());
    });
    expect(check).toHaveBeenCalledWith({ ids: [free.id, linked.id] });
    const dialog = await screen.findByRole("dialog", { name: "Delete customers permanently" });
    const can = within(dialog).getByRole("region", { name: "Can be deleted" });
    const cannot = within(dialog).getByRole("region", { name: "Cannot be deleted" });
    expect(can.textContent).toContain("Can be deleted (1)");
    expect(can.textContent).toContain(free.name);
    expect(can.textContent).toContain("contacts, addresses, bank accounts, products, sales lines");
    expect(can.textContent).toContain("This cannot be undone");
    expect(cannot.textContent).toContain(linked.name);
    expect(cannot.textContent).toContain("Same name found in tasks (2) · KYC attachments (1)");
    expect(within(cannot).getByRole("button", { name: "Deactivate instead (1)" })).toBeTruthy();

    const go = within(dialog).getByRole("button", { name: "Delete 1 customer" }) as HTMLButtonElement;
    const box = within(dialog).getByRole("textbox", { name: "Type DELETE to confirm" });
    expect(go.disabled).toBe(true);
    for (const wrong of ["delete", "DELET", "Delete", "DELETE IT"]) {
      fireEvent.change(box, { target: { value: wrong } });
      expect(go.disabled, wrong).toBe(true);
    }
    expect(del).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "DELETE" } });
    expect(go.disabled).toBe(false);

    del.mockResolvedValueOnce({
      ok: true,
      deleted: [{ customer: { id: free.id, name: free.name, code: free.code }, contacts: [], addresses: [], bankAccounts: [], products: [], salesLines: [], creditLimitEvents: [] }],
      skipped: [],
      failed: [],
      deletedBy: "Made Up Admin",
      deletedAt: "2026-12-26T10:00:00.000Z",
    });
    await act(async () => {
      fireEvent.click(go);
    });
    expect(del).toHaveBeenCalledWith({ ids: [free.id], confirm: "DELETE" });
    await screen.findByText("Deleted 1 · Skipped 1 · Failed 0");
    expect(within(screen.getByRole("region", { name: "Skipped" })).getByText(/Same name found in tasks/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Download deleted customers \(Excel\)/ })).toBeTruthy();
    // Off the list at once, the counts with it.
    expect(screen.queryByText(free.name, { selector: "td *, td" })).toBeNull();
    expect(total()).toBe("2");
    expect(h.refresh).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a customer with linked records only: nothing to delete, Deactivate instead is offered and works", async () => {
    const linked = client(1);
    page([linked]);
    tick(linked.name);
    check.mockResolvedValueOnce({ ok: true, deletable: [], blocked: [checked(linked, ["Linked to a Collection Master company (1)"])], missing: [] });
    await act(async () => {
      fireEvent.click(deleteButton());
    });
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("None. Every ticked customer has linked records.");
    expect(within(dialog).queryByRole("button", { name: /^Delete \d/ })).toBeNull();
    setActive.mockResolvedValueOnce(ok([linked]));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate instead (1)" }));
    });
    expect(setActive).toHaveBeenCalledWith({ ids: [linked.id], active: false });
    expect(within(dialog).getByText("1 customer deactivated instead.")).toBeTruthy();
    expect(within(dialog).getByText("All of these are inactive.")).toBeTruthy();
    expect(del).not.toHaveBeenCalled();
  });

  it("a failed check deletes nothing and says so", async () => {
    const a = client(1);
    page([a]);
    tick(a.name);
    check.mockResolvedValueOnce({ ok: false, error: "Only admins can deactivate or delete customers." });
    await act(async () => {
      fireEvent.click(deleteButton());
    });
    expect((await screen.findByRole("alert")).textContent).toBe("Only admins can deactivate or delete customers. Nothing was deleted.");
    expect(del).not.toHaveBeenCalled();
  });
});

describe("selection", () => {
  it("the header box ticks this page only; Select all N matching customers ticks every match", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => client(i + 1));
    page(rows);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select this page" }));
    expect(deactivate().textContent).toBe("Deactivate (25)");
    fireEvent.click(screen.getByRole("button", { name: "Select all 30 matching customers" }));
    expect(deactivate().textContent).toBe("Deactivate (30)");
    expect(screen.getByText("All 30 matching customers are selected")).toBeTruthy();

    check.mockResolvedValueOnce({ ok: true, deletable: rows.map((r) => checked(r)), blocked: [], missing: [] });
    await act(async () => {
      fireEvent.click(deleteButton());
    });
    expect(check).toHaveBeenCalledWith({ ids: expect.arrayContaining(rows.map((r) => r.id)) });
    expect(check.mock.calls[0]![0]).toEqual({ ids: expect.any(Array) });
    expect((check.mock.calls[0]![0] as { ids: string[] }).ids).toHaveLength(30);
  });

  it("a new search or filter clears the ticks", () => {
    const rows = [client(1), client(2)];
    page(rows);
    tick(rows[0]!.name);
    expect(deactivate().textContent).toBe("Deactivate (1)");
    fireEvent.change(screen.getByPlaceholderText(/Search company/), { target: { value: "Made Up Co 0" } });
    expect(deactivate().textContent).toBe("Deactivate");
    expect(screen.queryByText("selected")).toBeNull();
  });

  it("sends a long selection to the server in parts (the check takes 200 a call)", async () => {
    const rows = Array.from({ length: 201 }, (_, i) => client(i + 1));
    page(rows);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select this page" }));
    fireEvent.click(screen.getByRole("button", { name: "Select all 201 matching customers" }));
    expect(deleteButton().textContent).toBe("Delete permanently (201)");
    check.mockImplementation(async (input) => ({
      ok: true,
      deletable: rows.filter((r) => (input as { ids: string[] }).ids.includes(r.id)).map((r) => checked(r)),
      blocked: [],
      missing: [],
    }));
    await act(async () => {
      fireEvent.click(deleteButton());
    });
    await screen.findByText("Can be deleted (201)");
    expect(check.mock.calls.map((c) => (c[0] as { ids: string[] }).ids.length)).toEqual([200, 1]);
  });
});
