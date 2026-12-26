// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// Editing in the Customer Master: only changed fields are sent, each with the
// value it had when the person saw it; "Save and next"; a conflict is shown,
// not overwritten; two quick edits of one row go one after the other.
// The save action is MOCKED and the customers are made up; nothing touches a database.
const h = vi.hoisted(() => ({ save: vi.fn(), toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/master-setup/customer-master" }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/app/(forms-module)/forms/client-kyc/actions", () => ({
  reactivateClients: vi.fn(), setClientsDormant: vi.fn(), saveClientChanges: h.save, updateClientProducts: vi.fn(), bulkImportClients: vi.fn(),
  previewClientImport: vi.fn(), markNotDuplicate: vi.fn(), undoNotDuplicate: vi.fn(),
}));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ deleteMasterCustomer: vi.fn() }));
vi.mock("@/app/(forms-module)/forms/client-kyc/customer-manage-actions", () => ({ setCustomersActive: vi.fn(), checkCustomersForDelete: vi.fn(), deleteCustomersPermanently: vi.fn() }));

import { ClientMasterTable } from "@/components/forms/client-master-table";
import type { ClientBulkOptions } from "@/lib/forms/client-bulk-columns";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";

afterEach(cleanup);
beforeEach(() => {
  h.save.mockReset();
  for (const f of Object.values(h.toast)) f.mockReset();
});

const none: string[] = [];
const options = Object.fromEntries(
  ["salesPeople", "products", "customerTypes", "industryTypes", "gstRegistrationTypes", "states", "countries", "currencies", "paymentTerms", "freightCharges", "transporters", "quantityDeviations", "designations", "departments", "contactTypes", "addressTypes", "grades", "yesNo", "activeStatus"].map((k) => [k, none]),
) as unknown as ClientBulkOptions;

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const LOADED = "2026-11-01T00:00:00.000Z";
const row = (n: number, name: string, extra: Partial<ClientMasterRow> = {}): ClientMasterRow => ({
  id: ID(n), name, code: `C-00${n}`, grade: null, customerTypes: [], industryTypes: [], tags: [], products: [], salesRepId: null, salesRepName: null,
  gstin: null, exportClient: null, creditLimit: null, isActive: true, focusedView: false, dormantAt: null, createdAt: LOADED, panNo: null,
  gstRegistrationType: null, msmeUdyamNo: null, tinNumber: null, website: null, testCertificateNeeded: false, tcsApplicable: false, state: null, creditDays: null,
  paymentTerms: null, freightCharges: null, transporter: null, quantityDeviation: null, iecNumber: null, currency: null, country: null, otherReferences: null,
  notes: null, reference: null, contactId: null, contactFirstName: null, contactLastName: null, contactNo: null, contactEmail: null,
  addressId: null, addressStreet: null, addressMoreLines: null, addressCity: null, addressPinCode: null, addressCountry: null,
  updatedAt: LOADED, updatedByName: null, ...extra,
});
const alpha = row(1, "Made Up Alpha Co", { gstin: "24AAAAA0000A1Z5", reference: "Ref A", contactNo: "9000000000", updatedByName: "Made Up Clerk" });
const beta = row(2, "Made Up Beta Co");
const gamma = row(3, "Made Up Gamma Co", { gstin: "27BBBBB1111B1Z5" });
const Page = ({ clients }: { clients: ClientMasterRow[] }) => (
  <ClientMasterTable clients={clients} salesPeople={[]} bulkOptions={options} title="Customer Master" csvName="customer-master" />
);
const later = (n: number) => `2026-12-0${n}T10:00:00.000Z`;
const saved = (r: ClientMasterRow) => ({ ok: true, row: r, saved: [], warnings: [] });

/** Tick one customer's row and press Edit in the selection bar. */
async function openEditor(name: string) {
  const tr = screen.getByText(name).closest("tr")!;
  fireEvent.click(within(tr).getByLabelText("Select row"));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  return screen.findByRole("dialog", { name: `Edit ${name}` });
}

describe("the Edit dialog", () => {
  it("sends only the changed field with the value it was opened with, then Save and next opens the next customer", async () => {
    render(<Page clients={[gamma, beta, alpha]} />);
    const dialog = await openEditor("Made Up Alpha Co");
    expect(dialog.textContent).toContain("Last edited by Made Up Clerk");

    h.save.mockResolvedValue(saved({ ...alpha, contactNo: "9111111111", updatedAt: later(1) }));
    fireEvent.change(within(dialog).getByLabelText(/^Contact No/), { target: { value: "9111111111" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save and next" }));
    });

    expect(h.save).toHaveBeenCalledTimes(1);
    expect(h.save).toHaveBeenCalledWith({ id: ID(1), changes: { contactNo: "9111111111" }, base: { contactNo: "9000000000" } });
    // Company A–Z: Beta follows Alpha.
    const next = await screen.findByRole("dialog", { name: "Edit Made Up Beta Co" });
    // And Alpha already holds the saved number, without a reload.
    fireEvent.click(within(next).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Alpha is still the one ticked.
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const again = await screen.findByRole("dialog", { name: "Edit Made Up Alpha Co" });
    expect((within(again).getByLabelText(/^Contact No/) as HTMLInputElement).value).toBe("9111111111");
  });

  it("saves nothing when nothing changed, and says when the last customer is reached", async () => {
    render(<Page clients={[alpha, beta, gamma]} />);
    const dialog = await openEditor("Made Up Gamma Co");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save and next" }));
    });
    expect(h.save).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith("That was the last customer in this list.");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("blocks a badly formed value, allows a blank one, and warns of a GSTIN another customer has", async () => {
    render(<Page clients={[alpha, beta, gamma]} />);
    const dialog = await openEditor("Made Up Beta Co");
    fireEvent.change(within(dialog).getByLabelText(/^PAN \/ IT No/), { target: { value: "ABC" } });
    expect(dialog.textContent).toContain("A PAN is 5 letters, 4 digits, 1 letter");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    });
    expect(h.save).not.toHaveBeenCalled();
    expect(h.toast.error).toHaveBeenCalledWith("A PAN is 5 letters, 4 digits, 1 letter, like AAAAA0000A.");

    fireEvent.change(within(dialog).getByLabelText(/^PAN \/ IT No/), { target: { value: "" } });
    fireEvent.change(within(dialog).getByLabelText(/^GSTIN/), { target: { value: "24aaaaa0000a1z5" } });
    expect(dialog.textContent).toContain("Also on Made Up Alpha Co (C-001). You can still save.");
    h.save.mockResolvedValue({ ...saved({ ...beta, gstin: "24AAAAA0000A1Z5", updatedAt: later(2) }), warnings: ["GSTIN 24AAAAA0000A1Z5 is also on Made Up Alpha Co (C-001)."] });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    });
    expect(h.save).toHaveBeenCalledWith({ id: ID(2), changes: { gstin: "24aaaaa0000a1z5" }, base: { gstin: "" } });
    expect(h.toast.warning).toHaveBeenCalledWith("GSTIN 24AAAAA0000A1Z5 is also on Made Up Alpha Co (C-001).");
  });

  it("shows a conflict instead of overwriting, and a second save is checked against their version", async () => {
    render(<Page clients={[alpha, beta, gamma]} />);
    const dialog = await openEditor("Made Up Alpha Co");
    const theirs = { ...alpha, contactNo: "9222222222", updatedAt: later(3), updatedByName: "Made Up Other" };
    const message = "Made Up Other changed Contact No (now 9222222222) at 3 Dec 2026, 3:30 pm, while you were editing.";
    h.save.mockResolvedValueOnce({ ok: false, conflict: true, error: message, row: theirs });
    fireEvent.change(within(dialog).getByLabelText(/^Contact No/), { target: { value: "9111111111" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    });
    expect(h.toast.error).toHaveBeenCalledWith(message);
    // Still open, still holding what was typed.
    expect((within(screen.getByRole("dialog")).getByLabelText(/^Contact No/) as HTMLInputElement).value).toBe("9111111111");
    expect(screen.getByRole("dialog").textContent).toContain("Last edited by Made Up Other");

    h.save.mockResolvedValueOnce(saved({ ...theirs, contactNo: "9111111111", updatedAt: later(4) }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save changes" }));
    });
    expect(h.save).toHaveBeenLastCalledWith({ id: ID(1), changes: { contactNo: "9111111111" }, base: { contactNo: "9222222222" } });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("cells edited in place", () => {
  it("two quick edits of one row go one after the other, each based on what the person saw", async () => {
    const shown = { ...alpha, creditLimit: "100000.00" };
    render(<Page clients={[shown, beta, gamma]} />);
    let finishFirst!: (v: unknown) => void;
    h.save.mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)));
    h.save.mockImplementationOnce(async () => ({ ok: false, conflict: true, error: "Made Up Other changed Credit Limit (now 300000)", row: null }));

    const tr = screen.getByText("Made Up Alpha Co").closest("tr")!;
    const gstin = within(tr).getByDisplayValue("24AAAAA0000A1Z5");
    fireEvent.focus(gstin);
    fireEvent.change(gstin, { target: { value: "24AAAAA0000A2Z4" } });
    fireEvent.blur(gstin);
    const limit = tr.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
    fireEvent.focus(limit);
    fireEvent.change(limit, { target: { value: "250000" } });
    fireEvent.blur(limit);

    // The second waits for the first.
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save).toHaveBeenCalledWith({ id: ID(1), changes: { gstin: "24AAAAA0000A2Z4" }, base: { gstin: "24AAAAA0000A1Z5" } });
    // The first comes back showing someone else's newer credit limit…
    await act(async () => {
      finishFirst(saved({ ...shown, gstin: "24AAAAA0000A2Z4", creditLimit: "300000.00", updatedAt: later(5) }));
    });
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
    // …and the second still goes with the figure the person was looking at, so the server catches it.
    expect(h.save).toHaveBeenLastCalledWith({ id: ID(1), changes: { creditLimit: "250000" }, base: { creditLimit: "100000.00" } });
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Made Up Other changed Credit Limit (now 300000)"));
  });

  it("a second edit of a field just saved here is based on what was saved", async () => {
    render(<Page clients={[alpha, beta, gamma]} />);
    h.save.mockImplementationOnce(async () => saved({ ...alpha, gstin: "24AAAAA0000A2Z4", updatedAt: later(7) }));
    const gstin = screen.getByDisplayValue("24AAAAA0000A1Z5");
    fireEvent.focus(gstin);
    fireEvent.change(gstin, { target: { value: "24AAAAA0000A2Z4" } });
    fireEvent.blur(gstin);
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));

    h.save.mockImplementationOnce(async () => saved({ ...alpha, gstin: "24AAAAA0000A3Z3", updatedAt: later(8) }));
    const again = await screen.findByDisplayValue("24AAAAA0000A2Z4");
    await waitFor(() => expect((again as HTMLInputElement).disabled).toBe(false));
    fireEvent.focus(again);
    fireEvent.change(again, { target: { value: "24AAAAA0000A3Z3" } });
    fireEvent.blur(again);
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
    expect(h.save).toHaveBeenLastCalledWith({ id: ID(1), changes: { gstin: "24AAAAA0000A3Z3" }, base: { gstin: "24AAAAA0000A2Z4" } });
  });
});
