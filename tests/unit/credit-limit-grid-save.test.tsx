// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// The Credit Limit grid saves only the credit cells that changed, each with the value the person saw — not the
// whole client as the sheet last loaded it. The save action is MOCKED and the clients are made up.
const h = vi.hoisted(() => ({ save: vi.fn(), toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/app/(forms-module)/forms/client-kyc/actions", () => ({ saveClientChanges: h.save }));

import { CreditLimitGrid } from "@/components/forms/credit-limit-grid";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";

afterEach(cleanup);
beforeEach(() => {
  h.save.mockReset();
  for (const f of Object.values(h.toast)) f.mockReset();
});

const LOADED = "2026-11-01T00:00:00.000Z";
const alpha: ClientMasterRow = {
  id: "00000000-0000-4000-8000-000000000001", name: "Made Up Alpha Co", code: "C-001", grade: "A", customerTypes: [], industryTypes: [], tags: [],
  products: [], salesRepId: null, salesRepName: "Made Up Rep", gstin: "24AAAAA0000A1Z5", exportClient: null, creditLimit: "500000.00", isActive: true,
  focusedView: false, dormantAt: null, createdAt: LOADED, panNo: null, gstRegistrationType: null, msmeUdyamNo: null, tinNumber: null, website: null,
  testCertificateNeeded: false, tcsApplicable: false, state: null, creditDays: 30, paymentTerms: null, freightCharges: null, transporter: null,
  quantityDeviation: null, iecNumber: null, currency: null, country: null, otherReferences: null, notes: "Old note", reference: null, contactId: null,
  contactFirstName: null, contactLastName: null, contactNo: null, contactEmail: null, addressId: null, addressStreet: null, addressMoreLines: null,
  addressCity: null, addressPinCode: null, addressCountry: null, updatedAt: LOADED, updatedByName: null,
};

describe("Credit Limit grid", () => {
  it("sends only the changed credit cell, with its base, through the Customer Master's save", async () => {
    h.save.mockResolvedValue({ ok: true, row: { ...alpha, creditLimit: "750000.00", updatedAt: "2026-12-01T00:00:00.000Z" }, saved: ["Credit Limit"], warnings: [] });
    render(<CreditLimitGrid clients={[alpha]} changes={[]} paymentTerms={[]} />);
    const box = screen.getByDisplayValue("500000.00") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "7,50,000" } });
    await act(async () => {
      fireEvent.blur(box);
    });
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save).toHaveBeenCalledWith({ id: alpha.id, changes: { creditLimit: "7,50,000" }, base: { creditLimit: "500000.00" } });
  });

  it("shows a conflict instead of overwriting", async () => {
    const message = "Made Up Other changed Credit Limit (now 600000) at 1 Dec 2026, 10:00 am, while you were editing.";
    h.save.mockResolvedValue({ ok: false, conflict: true, error: message, row: { ...alpha, creditLimit: "600000.00", updatedAt: "2026-12-01T00:00:00.000Z" } });
    render(<CreditLimitGrid clients={[alpha]} changes={[]} paymentTerms={[]} />);
    const days = screen.getByDisplayValue("30") as HTMLInputElement;
    fireEvent.change(days, { target: { value: "45" } });
    await act(async () => {
      fireEvent.blur(days);
    });
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(message));
    expect(h.save).toHaveBeenCalledWith({ id: alpha.id, changes: { creditDays: "45" }, base: { creditDays: "30" } });
  });
});
