import { beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Server-side rules for confirmation, escalation and closing — called DIRECTLY,
// without the UI. Session, grants (the permission matrix's resolved decisions),
// loader and queries are MOCKED; the real SQL is covered in
// tests/integration/collection-review.db.test.ts and the real grant resolution
// in tests/integration/collection-permissions.db.test.ts.
const COMPANY = "11111111-1111-4111-8111-111111111111";
const ESCALATION = "22222222-2222-4222-8222-222222222222";
const h = vi.hoisted(() => ({
  /** collectionPerson of the one listed party (null = unassigned). */
  person: "MANGESH" as string | null,
  holders: vi.fn(),
  admin: true as boolean,
  me: { id: "emp-asha", email: "asha@example.test", isActive: true, isAdmin: true, name: "Asha" } as Record<string, unknown> | null,
  /** The capabilities the current request holds. */
  caps: new Set<string>(),
  outstanding: 125000 as number | null,
  listed: true,
  recordConfirmation: vi.fn(),
  recordConfirmedAmount: vi.fn(),
  escalateCompany: vi.fn(),
  closeEscalationById: vi.fn(),
  listOpen: vi.fn(),
  listCommitments: vi.fn(),
  latest: vi.fn(),
  latestAmounts: vi.fn(),
  open: vi.fn(),
}));

vi.mock("@/lib/queries/collection-marks", () => ({ activeMarks: async () => ({ storageReady: true, byCompany: new Map() }) }));
vi.mock("server-only", () => ({}));
// Company visibility (lib/collections/scope-server.ts) is not under test here: every company is in scope. The real
// resolver, over real coordinator links, is covered by tests/integration/collection-tracker-scope.db.test.ts.
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => ({ kind: "all" }) }));
// Collection is its own module now (Admin → Access). Its gate is mocked to follow the session's admin flag — the
// admin bypass — so these tests keep exercising the collection.* capabilities exactly as before.
vi.mock("@/lib/auth/module-access", async () => {
  const { getCurrentEmployee } = await import("@/lib/auth/current");
  const inModule = async () => {
    const me = (await getCurrentEmployee()) as { isActive?: boolean; isAdmin?: boolean } | null;
    return !!me && me.isActive !== false && me.isAdmin === true;
  };
  return {
    canAccessModule: inModule,
    requireModuleAccess: async () => {
      const me = await getCurrentEmployee();
      if (!(await inModule())) throw new Error("Forbidden");
      return me;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_NOT_FOUND" });
  },
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/auth/current", () => ({
  requireAdmin: async () => {
    if (!h.admin) throw new Error("Forbidden");
    return h.me;
  },
  getCurrentEmployee: async () => (h.me ? { ...h.me, isAdmin: h.admin } : null),
}));
vi.mock("@/lib/auth/field-access", () => ({
  getMyFieldAccess: async () => Object.fromEntries([...h.caps].map((k) => [k, { allowed: true, source: "employee" }])),
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/collections/load", () => ({
  loadCollectionParties: async () => ({
    connected: true,
    parties: h.listed
      ? [{ partyName: "Alpha Traders", masterId: COMPANY, outstanding: h.outstanding, debit: null, credit: null, collectionPerson: h.person, coordinatorLabel: h.person, transactions: [] }]
      : [],
  }),
  loadTransactionsByMaster: async () => new Map(),
}));
vi.mock("@/lib/queries/collection-review", () => ({
  recordConfirmation: (...a: unknown[]) => h.recordConfirmation(...a),
  recordConfirmedAmount: (...a: unknown[]) => h.recordConfirmedAmount(...a),
  latestConfirmedAmounts: (...a: unknown[]) => h.latestAmounts(...a),
  escalateCompany: (...a: unknown[]) => h.escalateCompany(...a),
  isMissingColumn: (e: { code?: string } | null) => e?.code === "42703",
  closeEscalationById: (...a: unknown[]) => h.closeEscalationById(...a),
  listOpenEscalationsForReview: (...a: unknown[]) => h.listOpen(...a),
  latestConfirmations: (...a: unknown[]) => h.latest(...a),
  openEscalations: (...a: unknown[]) => h.open(...a),
}));
vi.mock("@/lib/auth/super-admin", () => ({ isSuperAdmin: (e: string | null | undefined) => e === "super@example.test" }));
vi.mock("@/lib/queries/collection-setup", () => ({ capabilityHolders: (...a: unknown[]) => h.holders(...a) }));
vi.mock("@/lib/queries/collection-commitments", () => ({ listOwnerCommitments: (...a: unknown[]) => h.listCommitments(...a) }));
vi.mock("@/lib/queries/collection-followups", () => ({ listFollowUps: async () => ({ storageReady: true, entries: [] }) }));
vi.mock("@/components/collections/commitments-table", () => ({ CommitmentsTable: () => null }));
// The Commitments page renders its table through CommitmentsWorkspace (company popup + Payment Done); stubbed by name
// here so the page's props can be read without loading the client components and their server actions.
vi.mock("@/components/collections/commitments-workspace", () => ({ CommitmentsWorkspace: function CommitmentsWorkspace() { return null; } }));
vi.mock("@/components/collections/collection-tracker", () => ({ CollectionTracker: () => null }));

import { escalateForReview, setCollectionConfirmation, setConfirmedAmount } from "@/app/(collection-module)/collection/actions";
import { closeEscalation } from "@/app/(collection-module)/collection/commitments/actions";

const missing = Object.assign(new Error("relation does not exist"), { code: "42P01" });
const proof = (employeeId: string, capability: string) => ({ employeeId, capability });

beforeEach(() => {
  h.person = "MANGESH";
  h.holders.mockReset().mockResolvedValue({ "collection.escalation.review": { people: 0, orgWide: false }, "collection.coordinator.assign": { people: 0, orgWide: false } });
  h.admin = true;
  h.me = { id: "emp-asha", email: "asha@example.test", isActive: true, isAdmin: true, name: "Asha" };
  // An ordinary admin: the ordinary Collection operations by the admin default, nothing sensitive.
  // The Commitments & Escalations page has its own key (granted here so the page tests can open it; what it shows still follows the section keys).
  h.caps = new Set(["collection.view", "collection.confirmation.set", "collection.escalation.create", "collection.followup.write", "collection.master.import", "collection.commitments.page"]);
  h.outstanding = 125000;
  h.listed = true;
  for (const f of [h.recordConfirmation, h.recordConfirmedAmount, h.escalateCompany, h.closeEscalationById, h.listOpen, h.listCommitments, h.latest, h.latestAmounts, h.open]) f.mockReset();
  h.latestAmounts.mockResolvedValue({ storageReady: true, byCompany: new Map() });
  h.escalateCompany.mockResolvedValue({ ok: true, escalationId: ESCALATION });
  h.closeEscalationById.mockResolvedValue(true);
  h.latest.mockResolvedValue({ storageReady: true, byCompany: new Map() });
  h.open.mockResolvedValue({ storageReady: true, byCompany: new Map() });
  h.listOpen.mockResolvedValue({ storageReady: true, rows: [] });
  h.listCommitments.mockResolvedValue({ storageReady: true, rows: [] });
});

describe("setCollectionConfirmation (collection.confirmation.set)", () => {
  it("non-admins, and admins without the capability, are refused before anything happens", async () => {
    h.admin = false;
    await expect(setCollectionConfirmation({ companyId: COMPANY, value: "yes" })).rejects.toThrow("Forbidden");
    h.admin = true;
    h.caps.delete("collection.confirmation.set");
    await expect(setCollectionConfirmation({ companyId: COMPANY, value: "yes" })).rejects.toThrow("Forbidden");
    expect(h.recordConfirmation).not.toHaveBeenCalled();
  });

  it("accepts only yes/no and never trusts a client-supplied actor", async () => {
    for (const bad of [{ companyId: COMPANY, value: "maybe" }, { companyId: COMPANY, value: "" }, { companyId: COMPANY }, { companyId: "x", value: "yes" }, { companyId: COMPANY, value: "yes", recordedById: "someone-else" }]) {
      expect((await setCollectionConfirmation(bad)).ok).toBe(false);
    }
    expect(h.recordConfirmation).not.toHaveBeenCalled();
  });

  it("saves Yes or No for a listed company, recorded as the signed-in employee", async () => {
    expect(await setCollectionConfirmation({ companyId: COMPANY, value: "no" })).toEqual({ ok: true });
    expect(await setCollectionConfirmation({ companyId: COMPANY, value: "yes" })).toEqual({ ok: true });
    expect(h.recordConfirmation.mock.calls).toEqual([
      [proof("emp-asha", "collection.confirmation.set"), COMPANY, "no"],
      [proof("emp-asha", "collection.confirmation.set"), COMPANY, "yes"],
    ]);
  });

  it("is unavailable when the approved source supplies no outstanding amount — nothing is saved", async () => {
    h.outstanding = null;
    const res = await setCollectionConfirmation({ companyId: COMPANY, value: "yes" });
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/no outstanding amount from an approved transaction source/) });
    expect(h.recordConfirmation).not.toHaveBeenCalled();
  });

  it("refuses a company the Collection Master doesn't list, and reports missing storage plainly", async () => {
    h.listed = false;
    expect((await setCollectionConfirmation({ companyId: COMPANY, value: "yes" })).ok).toBe(false);
    h.listed = true;
    h.recordConfirmation.mockRejectedValue(missing);
    expect(await setCollectionConfirmation({ companyId: COMPANY, value: "yes" })).toEqual({ ok: false, error: expect.stringMatching(/migration 0115 is pending/) });
  });
});

describe("setConfirmedAmount (collection.confirmation.set)", () => {
  it("non-admins, and admins without the capability, are refused before anything happens", async () => {
    h.admin = false;
    await expect(setConfirmedAmount({ companyId: COMPANY, amount: "100" })).rejects.toThrow("Forbidden");
    h.admin = true;
    h.caps.delete("collection.confirmation.set");
    await expect(setConfirmedAmount({ companyId: COMPANY, amount: "100" })).rejects.toThrow("Forbidden");
    expect(h.recordConfirmedAmount).not.toHaveBeenCalled();
  });

  it("validates the amount ON THE SERVER: negatives, zero, 3 decimals, text, numbers and extra fields are refused — nothing is written", async () => {
    for (const amount of ["-5", "0", "12.345", "abc", "", 500, undefined]) {
      const r = await setConfirmedAmount({ companyId: COMPANY, amount });
      expect(r.ok, String(amount)).toBe(false);
    }
    expect((await setConfirmedAmount({ companyId: COMPANY, amount: "500", recordedById: "someone" })).ok).toBe(false);
    expect(h.recordConfirmedAmount).not.toHaveBeenCalled();
  });

  it("saves a valid amount in canonical paise-exact form for a listed company, as the signed-in employee — whether or not an outstanding amount exists", async () => {
    h.outstanding = null; // the Yes/No answer would be unavailable; the amount is a separate value
    expect(await setConfirmedAmount({ companyId: COMPANY, amount: "₹25,450.5" })).toEqual({ ok: true });
    expect(h.recordConfirmedAmount).toHaveBeenCalledWith(proof("emp-asha", "collection.confirmation.set"), COMPANY, "25450.50");
    expect(h.recordConfirmation).not.toHaveBeenCalled(); // the Yes/No answer is never written
  });

  it("refuses a company the Collection Master doesn't list, and reports missing storage plainly", async () => {
    h.listed = false;
    expect(await setConfirmedAmount({ companyId: COMPANY, amount: "100" })).toEqual({ ok: false, error: "That company isn't in the Collection Master, so nothing was saved." });
    h.listed = true;
    h.recordConfirmedAmount.mockRejectedValue(missing);
    expect(await setConfirmedAmount({ companyId: COMPANY, amount: "100" })).toEqual({ ok: false, error: "Confirmed amounts can't be stored yet (migration 0123 is pending), so nothing was saved." });
  });
});

describe("escalateForReview (collection.escalation.create)", () => {
  it("refused without the capability, before anything happens", async () => {
    h.admin = false;
    await expect(escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." })).rejects.toThrow("Forbidden");
    h.admin = true;
    h.caps.delete("collection.escalation.create");
    await expect(escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." })).rejects.toThrow("Forbidden");
    expect(h.escalateCompany).not.toHaveBeenCalled();
  });

  it("escalates a listed company as the signed-in employee — even with no outstanding amount (no commitment is created)", async () => {
    h.outstanding = null;
    expect(await escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." })).toEqual({ ok: true });
    expect(h.escalateCompany).toHaveBeenCalledWith(proof("emp-asha", "collection.escalation.create"), COMPANY, "Customer disputes the invoice amount.");
  });

  it("a second escalation while one is open is refused with a neutral message (no reviewer named)", async () => {
    h.escalateCompany.mockResolvedValue({ ok: false, reason: "already-open" });
    const res = await escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." });
    expect(res).toEqual({ ok: false, error: "This company already has an open escalation awaiting review. Nothing new was created." });
  });

  it("refuses unknown companies and extra fields, and reports missing storage", async () => {
    h.listed = false;
    expect((await escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." })).ok).toBe(false);
    h.listed = true;
    expect((await escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount.", escalatedById: "x" })).ok).toBe(false);
    h.escalateCompany.mockRejectedValue(missing);
    expect(await escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." })).toEqual({ ok: false, error: expect.stringMatching(/migration 0115 is pending/) });
  });

  it("validates the Reason for Escalation ON THE SERVER, whatever the client sent — nothing is created for an invalid one", async () => {
    const cases: [unknown, RegExp][] = [
      [undefined, /Enter a reason for escalation/],
      [null, /Enter a reason for escalation/],
      ["", /Enter a reason for escalation/],
      ["   \n\t  ", /Enter a reason for escalation/],
      [42, /Enter a reason for escalation/],
      [["a reason"], /Enter a reason for escalation/],
      ["x".repeat(1001), /at most 1,000 characters/],
      ["  " + "x".repeat(1001) + "  ", /at most 1,000 characters/],
    ];
    for (const [reason, why] of cases) {
      const input = reason === undefined ? { companyId: COMPANY } : { companyId: COMPANY, reason };
      const res = await escalateForReview(input);
      expect(res.ok).toBe(false);
      expect(res.ok ? "" : res.error).toMatch(why);
    }
    expect(h.escalateCompany).not.toHaveBeenCalled();
  });

  it("stores the TRIMMED reason; exactly 1,000 characters is accepted", async () => {
    expect(await escalateForReview({ companyId: COMPANY, reason: "  Promised date missed twice.\n  " })).toEqual({ ok: true });
    expect(h.escalateCompany.mock.calls[0]![2]).toBe("Promised date missed twice.");
    expect(await escalateForReview({ companyId: COMPANY, reason: "y".repeat(1000) })).toEqual({ ok: true });
    expect((h.escalateCompany.mock.calls[1]![2] as string).length).toBe(1000);
  });

  it("while migration 0118 is not installed, nothing is escalated and the reason is not silently dropped", async () => {
    h.escalateCompany.mockRejectedValue(Object.assign(new Error('column "reason" of relation "collection_escalations" does not exist'), { code: "42703" }));
    expect(await escalateForReview({ companyId: COMPANY, reason: "Customer disputes the invoice amount." })).toEqual({ ok: false, error: "Escalation reasons can't be stored yet (migration 0118 is pending), so nothing was escalated." });
  });
});

describe("closeEscalation (collection.escalation.close)", () => {
  it("an admin without it — even one who may review — is Forbidden before any database call", async () => {
    await expect(closeEscalation({ escalationId: ESCALATION })).rejects.toThrow("Forbidden");
    h.caps.add("collection.escalation.review"); // reviewing doesn't imply closing
    await expect(closeEscalation({ escalationId: ESCALATION })).rejects.toThrow("Forbidden");
    expect(h.closeEscalationById).not.toHaveBeenCalled();
  });

  it("a holder closes an open escalation as themselves; an already-closed one says so", async () => {
    h.caps.add("collection.escalation.close");
    expect(await closeEscalation({ escalationId: ESCALATION })).toEqual({ ok: true });
    expect(h.closeEscalationById).toHaveBeenCalledWith(proof("emp-asha", "collection.escalation.close"), ESCALATION);
    h.closeEscalationById.mockResolvedValue(false);
    expect(await closeEscalation({ escalationId: ESCALATION })).toEqual({ ok: false, error: "That escalation is already closed or no longer exists." });
    expect((await closeEscalation({ escalationId: "nope" })).ok).toBe(false);
  });

  it("revocation applies to the next call", async () => {
    h.caps.add("collection.escalation.close");
    expect(await closeEscalation({ escalationId: ESCALATION })).toEqual({ ok: true });
    h.caps.delete("collection.escalation.close");
    await expect(closeEscalation({ escalationId: ESCALATION })).rejects.toThrow("Forbidden");
    expect(h.closeEscalationById).toHaveBeenCalledTimes(1);
  });
});

// ── page payloads ─────────────────────────────────────────────────────────────
function findProps(node: ReactNode, name: string): Record<string, unknown> | null {
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<Record<string, unknown> & { children?: ReactNode }>;
  if (typeof el.type === "function" && (el.type as { name?: string }).name === name) return el.props;
  const kids = el.props.children;
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const f = findProps(k as ReactNode, name);
    if (f) return f;
  }
  return null;
}

describe("pages", () => {
  it("Tracker: every Tracker user sees the confirmation and open-escalation status, never commitment data", async () => {
    h.latest.mockResolvedValue({ storageReady: true, byCompany: new Map([[COMPANY, { value: "no", recordedAt: new Date("2026-10-19T05:00:00Z"), recordedByName: "Asha" }]]) });
    h.open.mockResolvedValue({ storageReady: true, byCompany: new Map([[COMPANY, { id: ESCALATION, companyId: COMPANY, escalatedAt: new Date("2026-10-19T06:00:00Z"), escalatedByName: "Asha", confirmationAtEscalation: "no" }]]) });
    const { default: Page } = await import("@/app/(collection-module)/collection/tracker/page");
    const props = findProps(await Page(), "CollectionTracker")!;
    const row = (props.rows as Record<string, unknown>[])[0]!;
    expect(row.confirmation).toEqual({ value: "no", recordedAt: new Date("2026-10-19T05:00:00Z"), recordedByName: "Asha" });
    expect(row.openEscalation).toEqual({ escalatedAt: new Date("2026-10-19T06:00:00Z"), escalatedByName: "Asha" });
    expect(props.canSeeCommitments).toBe(false);
    expect(props).toMatchObject({ canSetConfirmation: true, canEscalate: true, canWriteFollowUps: true, canEditCommitments: false });
    expect(props.reviewStorageReady).toBe(true);
    expect(JSON.stringify(props.rows)).not.toMatch(/committed|commitment/i);
  });

  it("Tracker: without collection.view the page is refused before anything is loaded", async () => {
    h.caps.delete("collection.view");
    const { default: Page } = await import("@/app/(collection-module)/collection/tracker/page");
    await expect(Page()).rejects.toThrow("Forbidden");
    expect(h.latest).not.toHaveBeenCalled();
  });

  it("Escalations page: a reviewer (any holder — nobody is named) sees escalated companies, with no commitment data read or shown", async () => {
    h.caps.add("collection.escalation.review");
    h.listOpen.mockResolvedValue({
      storageReady: true,
      reasonStorageReady: true,
      rows: [{ id: ESCALATION, companyId: COMPANY, companyName: "Alpha Traders", collectionPerson: "MANGESH", escalatedAt: new Date("2026-10-19T06:00:00Z"), escalatedByName: "Asha", confirmationAtEscalation: null, reason: "Customer disputes the invoice amount." }],
    });
    h.latest.mockResolvedValue({ storageReady: true, byCompany: new Map([[COMPANY, { value: "yes", recordedAt: new Date(), recordedByName: "Asha" }]]) });
    const { default: Page } = await import("@/app/(collection-module)/collection/escalations/page");
    const props = findProps(await Page(), "CommitmentsTable")!;
    expect(props).toMatchObject({ showCommitments: false, showEscalations: true, canClose: false });
    expect(h.listCommitments).not.toHaveBeenCalled();
    expect(props.rows).toEqual([
      expect.objectContaining({
        companyId: COMPANY,
        companyName: "Alpha Traders",
        collectionPerson: "MANGESH",
        amount: null,
        committedDate: null,
        confirmation: "yes",
        outstanding: 125000,
        escalation: { id: ESCALATION, escalatedAt: new Date("2026-10-19T06:00:00Z"), escalatedByName: "Asha", confirmationAtEscalation: null, reason: "Customer disputes the invoice amount." },
      }),
    ]);
  });

  it("commitments-view only: commitments are read, escalations are not", async () => {
    h.caps.add("collection.commitments.view");
    const { default: Page } = await import("@/app/(collection-module)/collection/commitments/page");
    const props = findProps(await Page(), "CommitmentsWorkspace")!;
    expect(props).toMatchObject({ showCommitments: true });
    expect(h.listCommitments).toHaveBeenCalledWith(proof("emp-asha", "collection.commitments.view"));
    expect(h.listOpen).not.toHaveBeenCalled();
  });

  it("the page is not found without the page key (admins and super-admins included), and reads nothing", async () => {
    h.caps.delete("collection.commitments.page");
    h.caps.add("collection.commitments.view");
    h.caps.add("collection.escalation.review");
    const { default: Page } = await import("@/app/(collection-module)/collection/commitments/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    asSuperAdmin();
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.listCommitments).not.toHaveBeenCalled();
    expect(h.listOpen).not.toHaveBeenCalled();
  });

  // ── reviewer discoverability, setup notice, and the review page's states ───────
  const OPEN_ONE = () => h.open.mockResolvedValue({ storageReady: true, byCompany: new Map([[COMPANY, { id: ESCALATION, companyId: COMPANY, escalatedAt: new Date("2026-10-19T06:00:00Z"), escalatedByName: "Asha", confirmationAtEscalation: null }]]) });
  const trackerProps = async () => {
    const { default: Page } = await import("@/app/(collection-module)/collection/tracker/page");
    return findProps(await Page(), "CollectionTracker")!;
  };
  const asSuperAdmin = () => {
    h.me = { id: "emp-super", email: "super@example.test", isActive: true, isAdmin: true, name: "Super" };
  };

  it("Tracker: a holder of escalation.review gets the review-queue link with the open count; everyone else gets none", async () => {
    OPEN_ONE();
    h.caps.add("collection.escalation.review");
    expect((await trackerProps()).reviewQueue).toEqual({ openCount: 1, href: "/collection/escalations" });
    h.caps.delete("collection.escalation.review");
    expect((await trackerProps()).reviewQueue).toBeUndefined();
    // The queue is the Escalations page, which Review alone opens: the Commitments page key plays no part.
    h.caps.add("collection.escalation.review");
    h.caps.delete("collection.commitments.page");
    expect((await trackerProps()).reviewQueue).toEqual({ openCount: 1, href: "/collection/escalations" });
  });

  it("Tracker: a super-admin is told which grant is missing when escalations or unassigned parties wait for nobody", async () => {
    OPEN_ONE();
    h.person = null;
    asSuperAdmin();
    const props = await trackerProps();
    expect((props.setupHints as { id: string }[]).map((x) => x.id)).toEqual(["collection.escalation.review", "collection.coordinator.assign"]);
    expect(props.setupHref).toBe("/master-setup/access-control");
    // They are told; nothing is granted.
    expect(h.caps.has("collection.escalation.review")).toBe(false);
    expect(props.reviewQueue).toBeUndefined(); // super-admin status alone doesn't give the review queue either
  });

  it("Tracker: no setup notice once someone holds the capability, when nothing is waiting, or if the grants can't be read", async () => {
    asSuperAdmin();
    OPEN_ONE();
    h.person = null;
    h.holders.mockResolvedValue({ "collection.escalation.review": { people: 1, orgWide: false }, "collection.coordinator.assign": { people: 0, orgWide: true } });
    expect((await trackerProps()).setupHints).toEqual([]);
    h.holders.mockResolvedValue(null);
    expect((await trackerProps()).setupHints).toEqual([]);
    h.holders.mockResolvedValue({ "collection.escalation.review": { people: 0, orgWide: false }, "collection.coordinator.assign": { people: 0, orgWide: false } });
    h.open.mockResolvedValue({ storageReady: true, byCompany: new Map() });
    h.person = "MANGESH";
    expect((await trackerProps()).setupHints).toEqual([]);
  });

  it("Tracker: a non-super-admin never gets the setup notice, and the grants aren't even read", async () => {
    OPEN_ONE();
    h.person = null;
    h.caps.add("collection.escalation.review");
    const props = await trackerProps();
    expect(props.setupHints).toEqual([]);
    expect(props.setupHref).toBeUndefined();
    expect(h.holders).not.toHaveBeenCalled();
  });

  it("Review page: an escalated party is listed for every reviewer regardless of the reviewer's own coordinator label", async () => {
    h.caps.add("collection.escalation.review");
    h.person = "Someone Else"; // the reviewer's label never filters the queue
    h.listOpen.mockResolvedValue({
      storageReady: true,
      rows: [{ id: ESCALATION, companyId: COMPANY, companyName: "Alpha Traders", collectionPerson: "MANGESH", escalatedAt: new Date("2026-10-19T06:00:00Z"), escalatedByName: "Asha", confirmationAtEscalation: null }],
    });
    const { default: Page } = await import("@/app/(collection-module)/collection/escalations/page");
    const rows = findProps(await Page(), "CommitmentsTable")!.rows as { companyName: string; escalation: { id: string } | null }[];
    expect(rows.map((r) => [r.companyName, r.escalation?.id])).toEqual([["Alpha Traders", ESCALATION]]);
  });

  it("Review page: a reviewer with an empty queue is told what empty means; a commitments-only viewer is told theirs", async () => {
    const { default: Escalations } = await import("@/app/(collection-module)/collection/escalations/page");
    const { default: Commitments } = await import("@/app/(collection-module)/collection/commitments/page");
    h.caps.add("collection.escalation.review");
    expect(findProps(await Escalations(), "CommitmentsTable")!.emptyMessage).toMatch(/No escalations are waiting for review\. When someone escalates a party/);
    h.caps.delete("collection.escalation.review");
    h.caps.add("collection.commitments.view");
    expect(findProps(await Commitments(), "CommitmentsWorkspace")!.emptyMessage).toMatch(/No commitments recorded yet/);
  });

  it("Review page: a failed load shows a clear error panel — no table, no details, no crash", async () => {
    h.caps.add("collection.escalation.review");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    h.listOpen.mockRejectedValue(new Error("password authentication failed for user secret-db-user"));
    const { default: Page } = await import("@/app/(collection-module)/collection/escalations/page");
    const tree = await Page();
    expect(findProps(tree, "CommitmentsTable")).toBeNull();
    const html = renderToStaticMarkup(tree as ReactElement);
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/could not be loaded.*Nothing has been changed/);
    expect(html).toContain("Collection Escalations"); // the page still says where you are
    expect(html + JSON.stringify(err.mock.calls)).not.toMatch(/secret-db-user|password authentication/);
    // The same for the second stage (details for the listed companies).
    h.listOpen.mockResolvedValue({ storageReady: true, rows: [{ id: ESCALATION, companyId: COMPANY, companyName: "Alpha Traders", collectionPerson: null, escalatedAt: new Date(), escalatedByName: null, confirmationAtEscalation: null }] });
    h.latest.mockRejectedValue(new Error("boom"));
    const second = await Page();
    expect(renderToStaticMarkup(second as ReactElement)).toContain('role="alert"');
    err.mockRestore();
  });

  it("Review page: while migration 0118 is not installed, reviewers are told reasons aren't available (escalations still listed)", async () => {
    h.caps.add("collection.escalation.review");
    h.listOpen.mockResolvedValue({ storageReady: true, reasonStorageReady: false, rows: [{ id: ESCALATION, companyId: COMPANY, companyName: "Alpha Traders", collectionPerson: null, escalatedAt: new Date(), escalatedByName: "Asha", confirmationAtEscalation: null, reason: null }] });
    const { default: Page } = await import("@/app/(collection-module)/collection/escalations/page");
    const tree = await Page();
    expect(JSON.stringify(tree)).toMatch(/Escalation reasons aren.+t available yet \(migration 0118 is pending\)/);
    expect((findProps(tree, "CommitmentsTable")!.rows as unknown[]).length).toBe(1);
    h.listOpen.mockResolvedValue({ storageReady: true, reasonStorageReady: true, rows: [] });
    expect(JSON.stringify(await Page())).not.toMatch(/migration 0118/);
  });

  it("Escalations page: not found without Review — even with the Commitments page key and the popup View key — and reads nothing; Review alone opens it, Close only with Close", async () => {
    h.caps = new Set(["collection.view", "collection.commitments.page", "collection.commitments.view"]);
    const { default: Page } = await import("@/app/(collection-module)/collection/escalations/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    asSuperAdmin(); // no implicit access for a super-admin either
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.listOpen).not.toHaveBeenCalled();
    expect(h.listCommitments).not.toHaveBeenCalled();
    h.me = { id: "emp-asha", email: "asha@example.test", isActive: true, isAdmin: true, name: "Asha" };
    h.caps = new Set(["collection.view", "collection.escalation.review"]);
    expect(findProps(await Page(), "CommitmentsTable")).toMatchObject({ showCommitments: false, showEscalations: true, canClose: false });
    h.caps.add("collection.escalation.close");
    expect(findProps(await Page(), "CommitmentsTable")).toMatchObject({ canClose: true });
    expect(h.listCommitments).not.toHaveBeenCalled(); // commitments are never read on the Escalations page
  });

  it("Commitments page: never reads or shows escalations, whatever the person holds", async () => {
    h.caps = new Set(["collection.view", "collection.commitments.page", "collection.commitments.view", "collection.escalation.review", "collection.escalation.close"]);
    const { default: Page } = await import("@/app/(collection-module)/collection/commitments/page");
    // The workspace fixes showEscalations / canClose to false; the page passes no escalation data at all.
    const props = findProps(await Page(), "CommitmentsWorkspace")!;
    expect(props).toMatchObject({ showCommitments: true });
    expect((props.rows as { escalation?: unknown }[]).every((r) => !r.escalation)).toBe(true);
    expect(h.listOpen).not.toHaveBeenCalled();
  });

  it("Review page: not found without the page key — even holding the popup View key and Review — and reads nothing; the page key alone opens it with nothing restricted shown", async () => {
    h.caps = new Set(["collection.view", "collection.commitments.view", "collection.escalation.review"]);
    const { default: Page } = await import("@/app/(collection-module)/collection/commitments/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.listOpen).not.toHaveBeenCalled();
    expect(h.listCommitments).not.toHaveBeenCalled();
    h.caps = new Set(["collection.view", "collection.commitments.page"]);
    const props = findProps(await Page(), "CommitmentsWorkspace")!;
    expect(props).toMatchObject({ showCommitments: false, rows: [] });
    expect(h.listOpen).not.toHaveBeenCalled();
    expect(h.listCommitments).not.toHaveBeenCalled();
  });
});
