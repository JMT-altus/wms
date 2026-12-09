// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

// Collection → Commitments: the company name opens the Collection Tracker's own popup, and Payment Done runs the
// Tracker's Collection Done (the same runner and action, completeCollection) — the company moves to Collection Logs
// and its commitment is shown as done, no longer pending, from its open closure. Sessions, capabilities, queries and
// the actions are mocked; nothing touches a database. The action's permission, scope and duplicate rules are proven in
// collection-marks-actions.test.ts, and the closure itself against Postgres in collection-done-closures.db.test.ts.
vi.setConfig({ testTimeout: 30_000 });
const h = vi.hoisted(() => ({
  caps: {} as Record<string, boolean>,
  scope: { kind: "all" } as { kind: "all" } | { kind: "coordinator"; label: string },
  commitmentRows: [] as unknown[],
  open: { storageReady: true, byCompany: new Map<string, unknown>() },
  logged: new Set<string>(),
  master: [] as { id: string; companyName: string; coordinatorLabel: string | null }[],
  latest: new Map<string, { amount: string; committedDate: string }>(),
  setMarks: vi.fn(),
  complete: vi.fn(),
  getCommitment: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: h.refresh, push: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/toast", () => ({ fireToast: vi.fn() }));
vi.mock("@/app/(collection-module)/collection/marks-actions", () => ({ setCompanyMarks: (...x: unknown[]) => h.setMarks(...x), completeCollection: (...x: unknown[]) => h.complete(...x) }));
vi.mock("@/app/(collection-module)/collection/actions", () => ({ saveFollowUp: vi.fn() }));
vi.mock("@/app/(collection-module)/collection/commitments/actions", () => ({
  getCompanyCommitment: (...x: unknown[]) => h.getCommitment(...x),
  saveCompanyCommitment: vi.fn(),
  closeEscalation: vi.fn(),
  addEscalationComment: vi.fn(),
}));
const proof = (k: string) => (h.caps[k] ? { employeeId: "emp-1", capability: k } : null);
vi.mock("@/lib/auth/capability", () => ({
  getCollectionCapability: async (k: string) => proof(k),
  requireCollectionCapability: async (k: string) => {
    const p = proof(k);
    if (!p) throw new Error("Forbidden");
    return p;
  },
  getCollectionCapabilities: async () => new Proxy({}, { get: (_t, k: string) => h.caps[k] === true }),
}));
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => h.scope }));
vi.mock("@/lib/queries/collection-commitments", () => ({
  listOwnerCommitments: async () => ({ storageReady: true, rows: [] }),
  latestCommitments: async () => ({ storageReady: true, byCompany: h.latest }),
}));
vi.mock("@/lib/collections/review-rows", () => ({ buildReviewRows: async () => ({ rows: h.commitmentRows, followUpsReady: true }) }));
vi.mock("@/lib/queries/collection-followups", () => ({ listFollowUps: async () => ({ storageReady: true, entries: [] }) }));
vi.mock("@/lib/queries/collection-closures", () => ({
  listClosures: async () => ({ storageReady: true, rows: [] }),
  openClosureCompanyIds: async () => ({ storageReady: true, ids: h.logged }),
  openClosuresFor: async (ids: string[]) => ({ storageReady: h.open.storageReady, byCompany: new Map([...h.open.byCompany].filter(([id]) => ids.includes(id))) }),
}));
vi.mock("@/lib/queries/collection-master", () => ({ listAllMasterCompanies: async () => ({ storageReady: true, rows: h.master }) }));
// The Tracker's loader: the scope is applied as the real one does (only in-scope companies are returned).
vi.mock("@/lib/collections/load", async () => {
  const { inScope } = await import("@/lib/collections/scope");
  return {
    loadCollectionParties: async (scope: Parameters<typeof inScope>[0]) => ({
      connected: true,
      transactions: { key: "none", label: "None", approved: false },
      parties: h.master
        .filter((c) => inScope(scope, c.coordinatorLabel))
        .map((c) => ({ partyName: c.companyName, debit: 1200, credit: null, outstanding: null, collectionPerson: c.coordinatorLabel, coordinatorLabel: c.coordinatorLabel, masterId: c.id, paymentTerms: "30 days", transactions: [], inLogs: h.logged.has(c.id) })),
    }),
  };
});

import { CommitmentsTable, type CommitmentView } from "@/components/collections/commitments-table";
import { CommitmentsWorkspace } from "@/components/collections/commitments-workspace";
import { buildRows } from "@/lib/collections/derive";
import CommitmentsPage from "@/app/(collection-module)/collection/commitments/page";
import LogsPage from "@/app/(collection-module)/collection/logs/page";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const view = (companyId: string, companyName: string, collectionPerson: string | null, amount: string | null): CommitmentView => ({
  companyId, companyName, collectionPerson, amount, committedDate: amount ? "2026-11-03" : null, recordedAt: amount ? new Date("2026-11-01T06:00:00Z") : null,
  comments: [], confirmation: null,
});
const views = [view(A, "Crozair Technicea", "BHAVISHA", "145730.00"), view(B, "Supertech Engineers", "BHAVISHA", "63000.00"), view(C, "A S Enterprises", "Gauri", "1500000.00")];
const partyRows = buildRows(
  [
    { partyName: "Crozair Technicea", debit: 145730, credit: null, outstanding: null, collectionPerson: "BHAVISHA", coordinatorLabel: "BHAVISHA", masterId: A, paymentTerms: "30 days", transactions: [] },
    { partyName: "Supertech Engineers", debit: 63000, credit: 500, outstanding: null, collectionPerson: "BHAVISHA", coordinatorLabel: "BHAVISHA", masterId: B, paymentTerms: "Advance", transactions: [] },
  ],
  [],
);
const popup = { rows: partyRows, storageReady: true, canSeeCommitments: true, canEditCommitments: false, canWriteFollowUps: true };
const workspace = (over: Partial<Parameters<typeof CommitmentsWorkspace>[0]> = {}) =>
  render(<CommitmentsWorkspace rows={views} today="2026-12-08" showCommitments emptyMessage="none" popup={popup} done={{}} markableIds={[A, B]} {...over} />);
const row = (name: string) => screen.getByText(name, { selector: "button, td" }).closest("tr")!;

beforeEach(() => {
  h.caps = {};
  h.scope = { kind: "all" };
  h.commitmentRows = views;
  h.open = { storageReady: true, byCompany: new Map() };
  h.logged = new Set();
  h.master = [
    { id: A, companyName: "Crozair Technicea", coordinatorLabel: "BHAVISHA" },
    { id: B, companyName: "Supertech Engineers", coordinatorLabel: "BHAVISHA" },
    { id: C, companyName: "A S Enterprises", coordinatorLabel: "Gauri" },
  ];
  h.latest = new Map();
  h.setMarks.mockReset().mockResolvedValue({ ok: true, updated: 1, skipped: 0 });
  h.complete.mockReset().mockResolvedValue({ ok: true, updated: 1, skipped: 0 });
  h.getCommitment.mockReset().mockResolvedValue({ ok: true, storageReady: true, commitment: { amount: "145730.00", committedDate: "2026-11-03", recordedAt: new Date() }, history: [] });
  h.refresh.mockReset();
});
afterEach(cleanup);

describe("company name → the Collection Tracker's company popup", () => {
  it("opens the Tracker's popup for the clicked company, with that company's details and its commitment section", async () => {
    workspace();
    fireEvent.click(screen.getByRole("button", { name: "Crozair Technicea" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Crozair Technicea")).toBeTruthy();
    expect(within(dialog).getByText("30 days")).toBeTruthy(); // payment terms from the Tracker's row
    expect(await within(dialog).findByRole("region", { name: "Commitment" })).toBeTruthy();
    expect(h.getCommitment).toHaveBeenCalledWith(A);
  });

  it("each company opens its own data; closing returns to the list", async () => {
    workspace();
    fireEvent.click(screen.getByRole("button", { name: "Supertech Engineers" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Advance")).toBeTruthy();
    expect(within(dialog).queryByText("30 days")).toBeNull();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a company the viewer can't open in the Tracker (outside their scope) stays plain text; no popup at all without Tracker access", () => {
    workspace();
    expect(screen.queryByRole("button", { name: "A S Enterprises" })).toBeNull();
    cleanup();
    workspace({ popup: null });
    expect(screen.queryByRole("button", { name: "Crozair Technicea" })).toBeNull();
  });

  it("the commitment information stays in the table: amount, date, collection person, confirmation", () => {
    workspace();
    const r = row("Crozair Technicea");
    for (const t of ["₹1,45,730", "03/11/26", "BHAVISHA", "Not set"]) expect(within(r).getByText(t)).toBeTruthy();
  });
});

describe("Payment Done — the Tracker's Collection Done, which moves the company to Collection Logs", () => {
  it("asks first, saying it moves to Collection Logs, then sends that company only, once, as done from the Commitments page", async () => {
    workspace();
    fireEvent.click(screen.getByRole("button", { name: "Payment done for Crozair Technicea" }));
    expect(h.complete).not.toHaveBeenCalled(); // the Tracker's confirmation comes first
    const confirm = await screen.findByRole("dialog", { name: /Mark payment done\?/ });
    expect(confirm.textContent).toMatch(/This company moves to Collection Logs and leaves the Collection Tracker; its commitment is no longer pending\./);
    expect(confirm.textContent).toMatch(/Nothing is deleted: comments, commitments, confirmations, escalations and balances stay with it\./);
    const yes = within(confirm).getByRole("button", { name: "Yes, move to Collection Logs" });
    await act(async () => {
      fireEvent.click(yes);
      fireEvent.click(yes); // a double click sends one request
    });
    await waitFor(() => expect(h.complete).toHaveBeenCalledTimes(1));
    expect(h.complete).toHaveBeenCalledWith({ companyIds: [A], origin: "commitments" });
    expect(h.setMarks).not.toHaveBeenCalled(); // no separate mark or logging system: the one Collection Done action
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it("a company in Collection Logs shows why, who and when, keeps its commitment, has no button and is not overdue or pending", () => {
    // Both companies are 30 days past a due date; only the one still pending reads as overdue.
    const overdue = views.map((v) => ({ ...v, due: [{ dueDate: "2026-11-08" }] }));
    workspace({ rows: overdue, done: { [A]: { label: "Payment done", at: new Date("2026-12-04T09:20:00Z"), byName: "MV" } }, markableIds: [B] });
    const r = row("Crozair Technicea");
    expect(r.getAttribute("data-payment")).toBe("done");
    expect(within(r).getByText("Payment done")).toBeTruthy();
    expect(within(r).getByText(/In Collection Logs · by MV/)).toBeTruthy();
    for (const t of ["₹1,45,730", "03/11/26", "BHAVISHA", "Not set"]) expect(within(r).getByText(t)).toBeTruthy(); // the commitment stays
    expect(within(r).queryByRole("button", { name: /Payment done for/ })).toBeNull();
    expect(within(r).queryByText("Commitment recorded")).toBeNull();
    expect(r.textContent).not.toMatch(/Overdue d+ day/);
    expect(row("Supertech Engineers").getAttribute("data-payment")).toBe("pending");
    expect(row("Supertech Engineers").textContent).toMatch(/Overdue 30 days/);
  });

  it("a company the ₹0 upload rule put in Collection Logs is also shown as done, saying why", () => {
    workspace({ done: { [B]: { label: "₹0 balance", at: new Date("2026-12-03T05:00:00Z"), byName: "Admin" } }, markableIds: [A] });
    const r = row("Supertech Engineers");
    expect(r.getAttribute("data-payment")).toBe("done");
    expect(within(r).getByText("₹0 balance")).toBeTruthy();
    expect(within(r).queryByRole("button", { name: /Payment done for/ })).toBeNull();
  });

  it("no button without the permission (markableIds empty), or for a company outside the scope", () => {
    workspace({ markableIds: [] });
    expect(screen.queryByRole("button", { name: /Payment done for/ })).toBeNull();
    cleanup();
    workspace({ markableIds: [A] });
    expect(screen.queryByRole("button", { name: "Payment done for A S Enterprises" })).toBeNull();
  });

  it("the Commitments page never shows escalations or a Close button, even for a row carrying one", () => {
    const escalated = { ...views[0]!, escalation: { id: "e1", escalatedAt: new Date(), escalatedByName: "Asha", confirmationAtEscalation: null, reason: "Disputed" } };
    workspace({ rows: [escalated] });
    expect(screen.queryByRole("columnheader", { name: "Escalation" })).toBeNull();
    expect(screen.queryByText("Escalated")).toBeNull();
    expect(screen.queryByRole("button", { name: /Close the escalation/ })).toBeNull();
  });

  it("the Escalations page's table (no new props) is unchanged: plain names, no payment status or button", () => {
    render(<CommitmentsTable rows={views} today="2026-12-08" />);
    expect(screen.queryByRole("button", { name: "Crozair Technicea" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Payment done/ })).toBeNull();
    expect(document.querySelector("[data-payment]")).toBeNull();
    expect(screen.getAllByText("Commitment recorded")).toHaveLength(3);
  });
});

describe("the Commitments page decides who gets the popup and Payment Done (server)", () => {
  const page = async () => render(await CommitmentsPage());
  const closed = (closeReason: string, closeSourceKey: string, closedByName: string | null) => ({ closedAt: new Date("2026-12-01T05:00:00Z"), closeReason, closeSourceKey, closedByName });

  it("Tracker users get the popup only in scope; Payment Done only with collection.done.set, in scope, and not already in Collection Logs", async () => {
    h.caps = { "collection.commitments.page": true, "collection.commitments.view": true, "collection.view": true, "collection.done.set": true };
    h.scope = { kind: "coordinator", label: "BHAVISHA" };
    h.open = { storageReady: true, byCompany: new Map([[B, closed("collection_done", "collection-commitments-payment-done", "MV")]]) };
    await page();
    expect(screen.getByRole("button", { name: "Crozair Technicea" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "A S Enterprises" })).toBeNull(); // Gauri's company: out of scope
    expect(screen.getByRole("button", { name: "Payment done for Crozair Technicea" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Payment done for Supertech Engineers" })).toBeNull(); // already in Collection Logs
    expect(screen.queryByRole("button", { name: "Payment done for A S Enterprises" })).toBeNull(); // out of scope
    const b = row("Supertech Engineers");
    expect(b.getAttribute("data-payment")).toBe("done");
    expect(within(b).getByText("Payment done")).toBeTruthy();
    expect(within(b).getByText(/In Collection Logs · by MV/)).toBeTruthy();
  });

  it("why a company is in Collection Logs comes from its open closure: Collection Done (Tracker), Payment Done, or a ₹0 upload", async () => {
    h.caps = { "collection.commitments.page": true, "collection.commitments.view": true };
    h.open = {
      storageReady: true,
      byCompany: new Map([
        [A, closed("collection_done", "collection-tracker-done", "Ravi")],
        [B, closed("outstanding_zero", "tracker-balances-upload", "Admin")],
      ]),
    };
    await page();
    expect(within(row("Crozair Technicea")).getByText("Collection done")).toBeTruthy();
    expect(within(row("Supertech Engineers")).getByText("₹0 balance")).toBeTruthy();
    expect(row("A S Enterprises").getAttribute("data-payment")).toBe("pending");
  });

  it("without collection.view there is no popup; without collection.done.set no Payment Done — the rows still show", async () => {
    h.caps = { "collection.commitments.page": true, "collection.commitments.view": true };
    await page();
    expect(screen.queryByRole("button", { name: "Crozair Technicea" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Payment done for/ })).toBeNull();
    expect(screen.getByText("Crozair Technicea")).toBeTruthy();
  });

  it("before Collection Logs storage exists there is no payment status and no button (nothing to move into)", async () => {
    h.caps = { "collection.commitments.page": true, "collection.commitments.view": true, "collection.view": true, "collection.done.set": true };
    h.open = { storageReady: false, byCompany: new Map() };
    await page();
    expect(document.querySelector("[data-payment]")).toBeNull();
    expect(screen.queryByRole("button", { name: /Payment done for/ })).toBeNull();
  });

  it("the page itself still needs collection.commitments.page", async () => {
    h.caps = { "collection.view": true, "collection.done.set": true };
    await expect(CommitmentsPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("Payment Done is the Tracker's Collection Done action, which requires collection.done.set and the caller's scope on the server", () => {
    const src = readFileSync(path.resolve(__dirname, "../../app/(collection-module)/collection/marks-actions.ts"), "utf8");
    const complete = src.slice(src.indexOf("export async function completeCollection"));
    expect(complete).toMatch(/requireCollectionCapability\("collection\.done\.set"\)/);
    expect(complete).toMatch(/loadCollectionParties\(await collectionScopeFor\(\)\)/);
    expect(readFileSync(path.resolve(__dirname, "../../components/collections/commitments-workspace.tsx"), "utf8")).toMatch(/useMarkRunner\(\{ origin: "commitments" \}\)/);
  });
});

describe("Collection Logs: Payment Done companies are IN the log now, not waiting beside it", () => {
  it("the page lists closure episodes only — the old 'awaiting a ₹0 balance upload' section is gone", async () => {
    h.caps = { "collection.logs.view": true };
    h.logged = new Set([A]);
    render(await LogsPage());
    expect(screen.queryByRole("region", { name: "Payment done, awaiting a ₹0 balance upload" })).toBeNull();
    expect(document.querySelector("[data-payment-done-awaiting]")).toBeNull();
    cleanup();
    h.caps = {};
    await expect(LogsPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
