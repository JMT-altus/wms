// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

// Client Master DD moved from Forms to Admin & Master Setup → System Libraries. Session, module access, loaders and
// (for the screen) the actions are MOCKED; the database is a recorder that touches nothing. Invented data only.
const h = vi.hoisted(() => ({
  me: null as null | { id: string; isAdmin: boolean; isActive: boolean },
  forms: true,
  kycReads: 0,
  dbCalls: [] as string[],
  actions: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (f: unknown) => f }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/master-setup/libraries" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => {
  const chain = (name: string) => () => {
    h.dbCalls.push(name);
    return { where: async () => [], set: () => ({ where: async () => [] }) };
  };
  return { db: { delete: chain("delete"), update: chain("update"), insert: chain("insert"), select: chain("select"), transaction: chain("transaction") } };
});
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireAdmin: async () => {
    if (!h.me?.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => m === "forms" && h.forms }));
vi.mock("@/lib/queries/master-data", () => ({
  listLookupItems: async () => [{ id: "l1", listKey: "customer_category", label: "OEM (L)", sortOrder: 10, isActive: true }],
  listIncentiveSlabs: async () => [],
  findOverlappingSlabs: () => [],
}));
vi.mock("@/lib/queries/client-kyc", async () => {
  const { KYC_LISTS, resolveKycList } = await import("@/lib/masters/kyc-dropdowns");
  return {
    listKycDropdowns: async () => {
      h.kycReads++;
      // Account Type is customised (two saved rows); every other list is still on its defaults.
      return KYC_LISTS.map((def) =>
        resolveKycList(def, def.key === "bank_account_type" ? [{ id: "r1", label: "Escrow" }, { id: "r2", label: "Overdraft" }] : []),
      );
    },
  };
});
vi.mock("@/app/(forms-module)/forms/client-kyc/cust-dropdown/actions", () => {
  for (const n of ["addKycOption", "adoptKycDefaults", "bulkAddKycOptions", "deleteKycOption", "moveKycOption", "renameKycOption", "resetKycList"]) h.actions[n] = vi.fn(async () => ({ ok: true }));
  return h.actions;
});
vi.mock("@/app/(masters)/master-setup/actions", () => ({ saveLookupItem: vi.fn(), deleteLookupItem: vi.fn(), saveIncentiveSlab: vi.fn(), deleteIncentiveSlab: vi.fn() }));

import LibrariesPage from "@/app/(masters)/master-setup/libraries/page";
import OldPage from "@/app/(forms-module)/forms/client-kyc/cust-dropdown/page";
import { navFor } from "@/components/forms/forms-sidebar";
import { KYC_CATEGORIES, KYC_LISTS } from "@/lib/masters/kyc-dropdowns";

const open = async (tab?: string) => render(await LibrariesPage({ searchParams: Promise.resolve(tab ? { tab } : {}) }));
const tabButton = (name: RegExp) => screen.queryByRole("button", { name });
/** The card of one list, found by its title. */
const card = (title: string) => screen.getByText(title, { selector: "strong" }).closest("div.rounded-section") as HTMLElement;
const click = async (el: Element) => act(async () => void fireEvent.click(el));

beforeEach(() => {
  h.me = { id: "admin-1", isAdmin: true, isActive: true };
  h.forms = true;
  h.kycReads = 0;
  h.dbCalls = [];
  for (const f of Object.values(h.actions)) f.mockClear();
  window.history.replaceState(null, "", "/master-setup/libraries");
});
afterEach(cleanup);

describe("where Client Master DD now is", () => {
  it("is gone from the Forms rail for everyone; the other Client KYC entries stay", () => {
    for (const [isAdmin, tally] of [[true, true], [true, false], [false, true], [false, false]] as const) {
      const items = navFor(isAdmin, tally);
      expect(items.map((i) => i.label)).not.toContain("Client Master DD");
      expect(items.map((i) => String(i.href))).not.toContain("/forms/client-kyc/cust-dropdown");
      expect(items.map((i) => String(i.href))).toEqual(expect.arrayContaining(["/forms/client-kyc/new", "/forms/client-kyc/banks", "/forms/client-kyc/recycle-bin"]));
    }
  });

  it("forwards the old address to the System Libraries section", () => {
    let thrown: unknown;
    try {
      OldPage();
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { digest: string }).digest).toContain("/master-setup/libraries?tab=client-master-dd");
  });

  it("is a third System Libraries section beside the unchanged two, and the address follows it", async () => {
    await open();
    expect(tabButton(/^Dropdown lists · \d+$/)?.getAttribute("aria-pressed")).toBe("true");
    expect(tabButton(/^Incentive slabs · 0$/)).toBeTruthy();
    expect(screen.getByText("OEM (L)")).toBeTruthy();
    await click(tabButton(/^Client Master DD · 12$/)!);
    expect(screen.getByRole("heading", { name: "Client Master DD" })).toBeTruthy();
    expect(screen.queryByText("OEM (L)", { selector: "span" })).toBeNull();
    expect(window.location.search).toBe("?tab=client-master-dd");
    await click(tabButton(/^Dropdown lists/)!);
    expect(window.location.search).toBe("");
    expect(screen.getByText("OEM (L)")).toBeTruthy();
  });

  it("opens directly from ?tab=client-master-dd", async () => {
    await open("client-master-dd");
    expect(screen.getByRole("heading", { name: "Client Master DD" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enter full screen" })).toBeTruthy();
  });
});

describe("who sees it: an admin who also has the Forms module", () => {
  it("an admin without Forms sees only the two original sections — even by link — and the lists aren't read", async () => {
    h.forms = false;
    await open("client-master-dd");
    expect(tabButton(/Client Master DD/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Client Master DD" })).toBeNull();
    expect(screen.getByText("OEM (L)")).toBeTruthy();
    expect(h.kycReads).toBe(0);
  });

  it("a non-admin can't open System Libraries at all", async () => {
    h.me = { id: "staff-1", isAdmin: false, isActive: true };
    await expect(LibrariesPage({ searchParams: Promise.resolve({ tab: "client-master-dd" }) })).rejects.toThrow("Forbidden");
    expect(h.kycReads).toBe(0);
  });

  it("the save actions refuse a signed-out person, a non-admin with Forms, and an admin without Forms — before the database", async () => {
    const real = await vi.importActual<typeof import("@/app/(forms-module)/forms/client-kyc/cust-dropdown/actions")>("@/app/(forms-module)/forms/client-kyc/cust-dropdown/actions");
    const id = "11111111-1111-4111-8111-111111111111";
    const every = () => [
      real.addKycOption("bank_name", "X"),
      real.renameKycOption("bank_name", id, "X"),
      real.deleteKycOption("bank_name", id),
      real.moveKycOption("bank_name", id, "up"),
      real.bulkAddKycOptions("bank_name", "X"),
      real.adoptKycDefaults("bank_account_type"),
      real.resetKycList("bank_name"),
    ];
    for (const [me, forms, error] of [
      [null, true, "Please sign in again."],
      [{ id: "s", isAdmin: false, isActive: true }, true, "Only an admin can change these lists."],
      [{ id: "a", isAdmin: true, isActive: true }, false, "You don't have access to Forms."],
    ] as const) {
      h.me = me;
      h.forms = forms;
      for (const r of await Promise.all(every())) expect(r).toEqual({ ok: false, error });
    }
    expect(h.dbCalls).toEqual([]);
    h.me = { id: "admin-1", isAdmin: true, isActive: true };
    h.forms = true;
    expect(await real.deleteKycOption("bank_name", id)).toEqual({ ok: true });
    expect(await real.resetKycList("bank_name")).toEqual({ ok: true });
    expect(await real.resetKycList("designation")).toMatchObject({ ok: false, error: expect.stringContaining("can't be cleared in bulk") });
    expect(h.dbCalls).toEqual(["delete", "delete"]);
  });
});

describe("the screen works as before inside System Libraries", () => {
  it("shows all twelve lists in five categories, with the counts, custom and default", async () => {
    await open("client-master-dd");
    for (const def of KYC_LISTS) expect(screen.getByText(def.label, { selector: "strong" })).toBeTruthy();
    expect(KYC_CATEGORIES).toHaveLength(5);
    for (const c of KYC_CATEGORIES) expect(screen.getByRole("heading", { name: c })).toBeTruthy();
    const total = KYC_LISTS.reduce((n, d) => n + (d.key === "bank_account_type" ? 2 : d.defaults.length), 0);
    expect(screen.getByText("Total Options").previousElementSibling?.textContent).toBe(String(total));
    expect(screen.getByText("Customized").previousElementSibling?.textContent).toBe("1");
    expect((within(card("Account Type")).getByDisplayValue("Escrow") as HTMLInputElement).value).toBe("Escrow");
  });

  it("filters by category and searches lists and options", async () => {
    await open("client-master-dd");
    await click(screen.getByRole("button", { name: /^Banking/ }));
    expect(screen.getAllByRole("heading", { level: 2 }).map((x) => x.textContent)).toEqual(["Banking"]);
    await click(screen.getByRole("button", { name: "All" }));
    fireEvent.change(screen.getByPlaceholderText("Search every list and option..."), { target: { value: "escrow" } });
    expect(screen.getByText("Account Type", { selector: "strong" })).toBeTruthy();
    expect(screen.queryByText("Designation", { selector: "strong" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Search every list and option..."), { target: { value: "zzzz" } });
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
  });

  it("adds, renames, reorders and bulk-adds through the same actions", async () => {
    await open("client-master-dd");
    const c = card("Account Type");
    const add = within(c).getByPlaceholderText("Add an option...");
    fireEvent.change(add, { target: { value: "Savings" } });
    await act(async () => void fireEvent.keyDown(add, { key: "Enter" }));
    expect(h.actions.addKycOption).toHaveBeenCalledWith("bank_account_type", "Savings");
    const first = within(c).getByDisplayValue("Escrow");
    fireEvent.change(first, { target: { value: "Escrow account" } });
    await act(async () => void fireEvent.keyDown(first, { key: "Enter" }));
    expect(h.actions.renameKycOption).toHaveBeenCalledWith("bank_account_type", "r1", "Escrow account");
    await click(within(c).getAllByTitle("Move down")[0]!);
    expect(h.actions.moveKycOption).toHaveBeenCalledWith("bank_account_type", "r1", "down");
    await click(within(c).getByRole("button", { name: /Bulk add/ }));
    fireEvent.change(within(c).getByPlaceholderText(/Value one/), { target: { value: "Current\nSavings" } });
    await click(within(c).getByRole("button", { name: /Add all/ }));
    expect(h.actions.bulkAddKycOptions).toHaveBeenCalledWith("bank_account_type", "Current\nSavings");
  });

  it("deletes and resets only after confirming; saves a default list's defaults", async () => {
    await open("client-master-dd");
    await click(within(card("Account Type")).getAllByTitle("Remove")[0]!);
    expect(h.actions.deleteKycOption).not.toHaveBeenCalled();
    await click(screen.getByRole("button", { name: "Delete permanently" }));
    expect(h.actions.deleteKycOption).toHaveBeenCalledWith("bank_account_type", "r1");
    await click(within(card("Account Type")).getByTitle("Reset to defaults"));
    expect(h.actions.resetKycList).not.toHaveBeenCalled();
    // The card's icon button and the dialog's button share the name; the dialog's is the one with the words on it.
    await click(screen.getAllByRole("button", { name: "Reset to defaults" }).find((b) => b.textContent === "Reset to defaults")!);
    expect(h.actions.resetKycList).toHaveBeenCalledWith("bank_account_type");
    await click(within(card("Designation")).getByTitle("Save these defaults so they can be edited"));
    expect(h.actions.adoptKycDefaults).toHaveBeenCalledWith("designation");
  });
});
