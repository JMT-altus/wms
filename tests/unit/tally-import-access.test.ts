import { beforeEach, describe, expect, it, vi } from "vitest";

// The Tally import rule (lib/auth/tally-import-access.ts), case by case, with the session, the Forms module decision and
// the resolved `tally.import` decision stubbed. The real resolver and real grant rows are exercised end to end in
// tests/integration/forms-tally-sections.db.test.ts.
const h = vi.hoisted(() => ({
  me: null as null | { id: string; isAdmin: boolean; isActive: boolean },
  forms: true,
  decision: undefined as undefined | { allowed: boolean; source: string },
  fail: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/current", () => ({ getCurrentEmployee: async () => h.me }));
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => m === "forms" && h.forms }));
vi.mock("@/lib/auth/field-access", () => ({
  getMyFieldAccess: async () => {
    if (h.fail) throw new Error("connection lost");
    return h.decision ? { "tally.import": h.decision } : {};
  },
}));

import { canOpenTallyImport, getTallyImportAccess } from "@/lib/auth/tally-import-access";

const staff = { id: "e1", isAdmin: false, isActive: true };
const admin = { id: "a1", isAdmin: true, isActive: true };
const allowFor = { allowed: true, source: "employee" };
const denyFor = { allowed: false, source: "employee" };
const inherit = { allowed: false, source: "default" };
const orgAllow = { allowed: true, source: "everyone" };
const orgDeny = { allowed: false, source: "everyone" };
const CLOSED = { open: false, canImport: false, deniedForPerson: false };

beforeEach(() => {
  h.me = staff;
  h.forms = true;
  h.decision = inherit;
  h.fail = false;
});

describe("getTallyImportAccess", () => {
  it("Allow for the person opens the screens and imports, admin or not", async () => {
    h.decision = allowFor;
    expect(await getTallyImportAccess()).toEqual({ open: true, canImport: true, deniedForPerson: false });
    h.me = admin;
    expect(await getTallyImportAccess()).toEqual({ open: true, canImport: true, deniedForPerson: false });
  });

  it("Inherit follows the org-wide setting, then the default (denied)", async () => {
    expect(await getTallyImportAccess()).toEqual(CLOSED);
    h.decision = orgAllow;
    expect(await getTallyImportAccess()).toEqual({ open: true, canImport: true, deniedForPerson: false });
    h.decision = orgDeny;
    expect(await getTallyImportAccess()).toEqual(CLOSED);
  });

  it("Deny for the person closes everything, for an admin too", async () => {
    h.decision = denyFor;
    expect(await getTallyImportAccess()).toEqual({ open: false, canImport: false, deniedForPerson: true });
    h.me = admin;
    expect(await getTallyImportAccess()).toEqual({ open: false, canImport: false, deniedForPerson: true });
  });

  it("an admin without the permission keeps the read-only screens (history) unless denied in person; an org-wide deny is not a personal Deny", async () => {
    h.me = admin;
    expect(await getTallyImportAccess()).toEqual({ open: true, canImport: false, deniedForPerson: false });
    h.decision = orgDeny;
    expect(await getTallyImportAccess()).toEqual({ open: true, canImport: false, deniedForPerson: false });
  });

  it("nothing opens outside the Forms module, signed out or deactivated — whatever the permission says", async () => {
    h.decision = allowFor;
    h.forms = false;
    expect(await getTallyImportAccess()).toEqual(CLOSED);
    h.me = { ...admin };
    expect(await getTallyImportAccess()).toEqual(CLOSED);
    h.forms = true;
    h.me = { ...staff, isActive: false };
    expect(await getTallyImportAccess()).toEqual(CLOSED);
    h.me = null;
    expect(await getTallyImportAccess()).toEqual(CLOSED);
  });

  it("a failed read is an error for the screens (shown as a load failure, never as access), and hides the ways in", async () => {
    h.fail = true;
    await expect(getTallyImportAccess()).rejects.toThrow("connection lost");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await canOpenTallyImport()).toBe(false);
    expect(err).toHaveBeenCalledOnce();
    err.mockRestore();
    h.fail = false;
    h.decision = allowFor;
    expect(await canOpenTallyImport()).toBe(true);
  });
});
