// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

// Collection → Commitments: Edit and Delete on EVERY comment the page shows, for the people allotted to the page
// (collection.commitments.page with collection.commitments.view — both explicit grants). They are the Collection
// Tracker's own controls (EditComment, which carries DeleteComment), calling the Commitments page's actions
// (editCommitmentComment / deleteCommitmentComment). The Collection Tracker keeps its own rule: your own comments only,
// through its own actions. Sessions, capabilities, queries and actions are mocked; nothing touches a database. The
// server's checks, against Postgres, are in tests/integration/collection-commitments-comment-actions.db.test.ts.
vi.setConfig({ testTimeout: 30_000 });
const ME = "emp-1";
const h = vi.hoisted(() => ({
  caps: {} as Record<string, boolean>,
  commitmentRows: [] as unknown[],
  master: [] as { id: string; companyName: string; coordinatorLabel: string | null }[],
  edit: vi.fn(),
  del: vi.fn(),
  cEdit: vi.fn(),
  cDel: vi.fn(),
  save: vi.fn(),
  toast: vi.fn(),
  refresh: vi.fn(),
  complete: vi.fn(),
  setMarks: vi.fn(),
  saveCommitment: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: h.refresh, push: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/toast", () => ({ fireToast: (...x: unknown[]) => h.toast(...x) }));
vi.mock("@/app/(collection-module)/collection/marks-actions", () => ({ setCompanyMarks: (...x: unknown[]) => h.setMarks(...x), completeCollection: (...x: unknown[]) => h.complete(...x) }));
// The Tracker's comment actions (your own comments).
vi.mock("@/app/(collection-module)/collection/actions", () => ({
  saveFollowUp: (...x: unknown[]) => h.save(...x),
  editFollowUpComment: (...x: unknown[]) => h.edit(...x),
  deleteFollowUpComment: (...x: unknown[]) => h.del(...x),
}));
// The Commitments page's comment actions (any comment on that page).
vi.mock("@/app/(collection-module)/collection/commitments/actions", () => ({
  getCompanyCommitment: vi.fn(),
  saveCompanyCommitment: (...x: unknown[]) => h.saveCommitment(...x),
  closeEscalation: vi.fn(),
  addEscalationComment: vi.fn(),
  editCommitmentComment: (...x: unknown[]) => h.cEdit(...x),
  deleteCommitmentComment: (...x: unknown[]) => h.cDel(...x),
}));
const proof = (k: string) => (h.caps[k] ? { employeeId: ME, capability: k } : null);
vi.mock("@/lib/auth/capability", () => ({
  getCollectionCapability: async (k: string) => proof(k),
  requireCollectionCapability: async (k: string) => {
    const p = proof(k);
    if (!p) throw new Error("Forbidden");
    return p;
  },
  getCollectionCapabilities: async () => new Proxy({}, { get: (_t, k: string) => h.caps[k] === true }),
}));
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => ({ kind: "coordinator", label: "BHAVISHA" }) }));
vi.mock("@/lib/queries/collection-commitments", () => ({ listOwnerCommitments: async () => ({ storageReady: true, rows: [] }) }));
vi.mock("@/lib/collections/review-rows", () => ({ buildReviewRows: async () => ({ rows: h.commitmentRows, followUpsReady: true }) }));
vi.mock("@/lib/queries/collection-followups", () => ({ listFollowUps: async () => ({ storageReady: true, entries: [] }) }));
vi.mock("@/lib/queries/collection-closures", () => ({ openClosuresFor: async () => ({ storageReady: true, byCompany: new Map() }) }));
vi.mock("@/lib/collections/load", async () => {
  const { inScope } = await import("@/lib/collections/scope");
  return {
    loadCollectionParties: async (scope: Parameters<typeof inScope>[0]) => ({
      connected: true,
      transactions: { key: "none", label: "None", approved: false },
      parties: h.master
        .filter((c) => inScope(scope, c.coordinatorLabel))
        .map((c) => ({ partyName: c.companyName, debit: 1200, credit: null, outstanding: null, collectionPerson: c.coordinatorLabel, coordinatorLabel: c.coordinatorLabel, masterId: c.id, paymentTerms: "30 days", transactions: [], inLogs: false })),
    }),
  };
});

import { CommitmentsTable, type CommitmentView } from "@/components/collections/commitments-table";
import { CommitmentsWorkspace } from "@/components/collections/commitments-workspace";
import { TrackerComments } from "@/components/collections/tracker-comments";
import type { CommentEntry } from "@/components/collections/comment-list";
import { buildRows } from "@/lib/collections/derive";
import CommitmentsPage from "@/app/(collection-module)/collection/commitments/page";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const c = (id: string, by: string | null, byName: string | null, note: string, at: string, over: Partial<CommentEntry> = {}): CommentEntry => ({
  id, note, createdById: by, createdByName: byName, createdAt: new Date(at), reviewerEscalationId: null, editedAt: null, editedByName: null, ...over,
});
const BH_A = c("ca3", "emp-2", "BH", "didnt recd call", "2026-12-04T09:20:00Z");
const MINE_A = c("ca2", ME, "MV", "Spoke to Huzeifa. Fund issue.", "2026-12-03T10:02:00Z");
const SV_A = c("ca1", "emp-3", "Saroj Veera", "She will release payment by 1st week of December", "2026-11-26T06:50:00Z");
const BH_B = c("cb2", "emp-2", "BH", "wa msg sent for balance payment", "2026-11-18T09:07:00Z");
const MINE_B = c("cb1", ME, "MV", "Cheque date 3/11 of Rs. 63k.", "2026-11-03T07:20:00Z");
const GONE_C = c("cc1", null, null, "Old note from a removed employee", "2026-10-26T06:50:00Z");
const view = (companyId: string, companyName: string, collectionPerson: string, amount: string, comments: CommentEntry[]): CommitmentView => ({
  companyId, companyName, collectionPerson, amount, committedDate: "2026-11-03", recordedAt: new Date("2026-11-01T06:00:00Z"), comments, confirmation: null,
});
const views = [
  view(A, "Crozair Technicea", "BHAVISHA", "145730.00", [BH_A, MINE_A, SV_A]),
  view(B, "Supertech Engineers", "BHAVISHA", "63000.00", [BH_B, MINE_B]),
  // Someone else's company (outside the viewer's Tracker scope): its comments are on the page too.
  view(C, "A S Enterprises", "Gauri", "1500000.00", [GONE_C]),
];
const partyRows = buildRows(
  [
    { partyName: "Crozair Technicea", debit: 145730, credit: null, outstanding: null, collectionPerson: "BHAVISHA", coordinatorLabel: "BHAVISHA", masterId: A, paymentTerms: "30 days", transactions: [] },
    { partyName: "Supertech Engineers", debit: 63000, credit: null, outstanding: null, collectionPerson: "BHAVISHA", coordinatorLabel: "BHAVISHA", masterId: B, paymentTerms: "30 days", transactions: [] },
  ],
  [],
);
const popup = { rows: partyRows, storageReady: true, canSeeCommitments: true, canEditCommitments: false, canWriteFollowUps: true };
const workspace = (over: Partial<Parameters<typeof CommitmentsWorkspace>[0]> = {}) =>
  render(<CommitmentsWorkspace rows={views} today="2026-12-09" showCommitments emptyMessage="none" popup={popup} done={{}} markableIds={[A, B]} canEditComments {...over} />);
const row = (name: string) => screen.getByText(name, { selector: "button, td" }).closest("tr")!;
const cell = (name: string) => within(row(name)).getByLabelText(`Comments for ${name}, newest first`);
const editBtns = (name: string) => within(row(name)).queryAllByRole("button", { name: new RegExp(`^Edit comment by .+ for ${name}$`) });
const deleteBtns = (name: string) => within(row(name)).queryAllByRole("button", { name: new RegExp(`^Delete comment by .+ for ${name}$`) });
const anyControl = () => screen.queryAllByRole("button", { name: /^(Edit|Delete) (your )?comment/ });
const auditOf = (text: string) => screen.getByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).closest("[data-comment-audit]")!;

beforeEach(() => {
  h.caps = {};
  h.commitmentRows = views;
  h.master = [
    { id: A, companyName: "Crozair Technicea", coordinatorLabel: "BHAVISHA" },
    { id: B, companyName: "Supertech Engineers", coordinatorLabel: "BHAVISHA" },
    { id: C, companyName: "A S Enterprises", coordinatorLabel: "Gauri" },
  ];
  for (const f of [h.edit, h.del, h.cEdit, h.cDel, h.save, h.toast, h.refresh, h.complete, h.setMarks, h.saveCommitment]) f.mockReset();
  h.complete.mockResolvedValue({ ok: true, updated: 1, skipped: 0 });
});
afterEach(cleanup);

describe("where Edit and Delete appear", () => {
  it("on every comment of every company — anyone's, not only your own, and outside your Tracker scope too", () => {
    workspace();
    expect(editBtns("Crozair Technicea")).toHaveLength(3);
    expect(deleteBtns("Crozair Technicea")).toHaveLength(3);
    expect(editBtns("Supertech Engineers")).toHaveLength(2);
    expect(deleteBtns("Supertech Engineers")).toHaveLength(2);
    expect(editBtns("A S Enterprises")).toHaveLength(1);
    expect(deleteBtns("A S Enterprises")).toHaveLength(1);
    // Each pair sits with its own comment and names that comment's author.
    for (const [text, author] of [["didnt recd call", "BH"], ["Spoke to Huzeifa", "MV"], ["She will release payment", "Saroj Veera"]] as const) {
      const group = auditOf(text).closest("[data-comment-actions]")!;
      expect(within(group as HTMLElement).getByRole("button", { name: `Edit comment by ${author} for Crozair Technicea` })).toBeTruthy();
      expect(within(group as HTMLElement).getByRole("button", { name: `Delete comment by ${author} for Crozair Technicea` })).toBeTruthy();
    }
    expect(within(row("A S Enterprises")).getByRole("button", { name: "Edit comment by Historical author unavailable for A S Enterprises" })).toBeTruthy();
  });

  it("nobody gets them when the page says no (no Commitments page access with the commitments)", () => {
    workspace({ canEditComments: false });
    expect(anyControl()).toHaveLength(0);
    expect(document.querySelector("[data-comment-actions]")).toBeNull();
    // Read-only renders exactly as before: no new class or wrapper.
    expect(cell("Crozair Technicea").className).toBe("block overflow-y-auto pr-1 max-h-[120px] max-w-[340px]");
  });

  it("the display is unchanged: the same User · Date & Time · Comment lines", () => {
    workspace();
    expect(auditOf("didnt recd call").textContent).toBe("User: BH · Date & Time: 04/12/26, 02:50 PM ISTComment: didnt recd call");
    expect(auditOf("Spoke to Huzeifa").textContent).toBe("User: MV · Date & Time: 03/12/26, 03:32 PM ISTComment: Spoke to Huzeifa. Fund issue.");
    const withControls = [...cell("Supertech Engineers").querySelectorAll("[data-comment-audit]")].map((e) => e.textContent);
    cleanup();
    workspace({ canEditComments: false });
    expect([...cell("Supertech Engineers").querySelectorAll("[data-comment-audit]")].map((e) => e.textContent)).toEqual(withControls);
  });
});

describe("editing any comment", () => {
  it("someone else's comment: the box opens with its text; Save sends it through the Commitments page's action with the row's company", async () => {
    h.cEdit.mockResolvedValue({ ok: true });
    workspace();
    const r = row("Crozair Technicea");
    fireEvent.click(within(r).getByRole("button", { name: "Edit comment by BH for Crozair Technicea" }));
    const box = within(r).getByRole("textbox", { name: "Edit comment for Crozair Technicea" }) as HTMLTextAreaElement;
    expect(box.value).toBe("didnt recd call");
    expect(cell("Crozair Technicea").className).toContain("has-[textarea]:max-h-none"); // the box is never cut off
    const save = within(r).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true); // unchanged
    fireEvent.change(box, { target: { value: "  didnt recd call — tried twice  " } });
    await act(async () => fireEvent.click(save));
    expect(h.cEdit).toHaveBeenCalledTimes(1);
    expect(h.cEdit).toHaveBeenCalledWith({ id: "ca3", expectedNote: "didnt recd call", note: "didnt recd call — tried twice", companyId: A });
    expect(h.edit).not.toHaveBeenCalled(); // never the Tracker's own-comments action
    expect(h.toast).toHaveBeenCalledWith({ message: "Comment updated.", type: "success" });
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(within(r).queryByRole("textbox")).toBeNull();
  });

  it("an empty comment can't be saved; a refusal is shown, the text kept, nothing refreshed", async () => {
    h.cEdit.mockResolvedValue({ ok: false, error: "That comment isn't on the Commitments page for this company, so nothing was changed." });
    workspace();
    const r = row("Supertech Engineers");
    fireEvent.click(within(r).getByRole("button", { name: "Edit comment by BH for Supertech Engineers" }));
    const box = within(r).getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "   " } });
    expect(within(r).getByRole("alert").textContent).toBe("A comment can't be empty.");
    expect((within(r).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "wa msg sent again" } });
    await act(async () => fireEvent.click(within(r).getByRole("button", { name: "Save" })));
    expect(within(r).getByRole("alert").textContent).toBe("That comment isn't on the Commitments page for this company, so nothing was changed.");
    expect((within(r).getByRole("textbox") as HTMLTextAreaElement).value).toBe("wa msg sent again");
    expect(h.toast).not.toHaveBeenCalled();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("Cancel closes the box without sending anything", () => {
    workspace();
    fireEvent.click(within(row("Crozair Technicea")).getByRole("button", { name: "Edit comment by Saroj Veera for Crozair Technicea" }));
    fireEvent.click(within(row("Crozair Technicea")).getByRole("button", { name: "Cancel" }));
    expect(within(row("Crozair Technicea")).queryByRole("textbox")).toBeNull();
    expect(h.cEdit).not.toHaveBeenCalled();
  });

  it("after an edit the author and the original date and time stay; the edited line names who edited it", () => {
    const edited = { ...BH_A, note: "didnt recd call — tried twice", editedAt: new Date("2026-12-09T08:15:00Z"), editedByName: "MV" };
    workspace({ rows: [view(A, "Crozair Technicea", "BHAVISHA", "145730.00", [edited, MINE_A])] });
    expect(auditOf("tried twice").textContent).toBe("User: BH · Date & Time: 04/12/26, 02:50 PM ISTComment: didnt recd call — tried twice" + "Edited 09/12/26 · 01:45 PM IST by MV");
  });
});

describe("deleting any comment", () => {
  it("asks first, saying whose comment it is and showing it; Cancel does nothing", () => {
    workspace();
    fireEvent.click(within(row("Crozair Technicea")).getByRole("button", { name: "Delete comment by Saroj Veera for Crozair Technicea" }));
    const dialog = screen.getByRole("dialog", { name: "Delete comment?" });
    expect(dialog.textContent).toContain("Are you sure you want to delete this comment?");
    expect(dialog.querySelector("[data-delete-comment-author]")!.textContent).toBe("User: Saroj Veera · Date & Time: 26/11/26, 12:20 PM IST");
    expect(dialog.textContent).toContain("She will release payment by 1st week of December");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.cDel).not.toHaveBeenCalled();
  });

  it("confirming sends the comment's id, the row's company and the text shown; success says so, closes and refreshes", async () => {
    h.cDel.mockResolvedValue({ ok: true });
    workspace();
    fireEvent.click(within(row("Crozair Technicea")).getByRole("button", { name: "Delete comment by BH for Crozair Technicea" }));
    await act(async () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })));
    expect(h.cDel).toHaveBeenCalledTimes(1);
    expect(h.cDel).toHaveBeenCalledWith({ id: "ca3", companyId: A, expectedNote: "didnt recd call" });
    expect(h.del).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenCalledWith({ message: "Comment deleted.", type: "success" });
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a refusal or failure is shown in the dialog and nothing else happens", async () => {
    h.cDel.mockResolvedValueOnce({ ok: false, error: "Forbidden-ish refusal" }).mockRejectedValueOnce(new Error("network"));
    workspace();
    fireEvent.click(within(row("Supertech Engineers")).getByRole("button", { name: "Delete comment by MV for Supertech Engineers" }));
    const dialog = screen.getByRole("dialog");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Delete" })));
    expect(within(dialog).getByRole("alert").textContent).toBe("Forbidden-ish refusal");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Delete" })));
    expect(within(dialog).getByRole("alert").textContent).toBe("The comment could not be deleted, so nothing was changed. Please try again.");
    expect(h.toast).not.toHaveBeenCalled();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

describe("the rest of the Commitments row is untouched", () => {
  it("commitment, person, confirmation and Payment Done are as before; comment actions never call them", async () => {
    h.cEdit.mockResolvedValue({ ok: true });
    h.cDel.mockResolvedValue({ ok: true });
    workspace();
    const r = row("Crozair Technicea");
    for (const t of ["₹1,45,730", "03/11/26", "BHAVISHA", "Not set", "Commitment recorded"]) expect(within(r).getByText(t)).toBeTruthy();
    fireEvent.click(within(r).getByRole("button", { name: "Edit comment by BH for Crozair Technicea" }));
    fireEvent.change(within(r).getByRole("textbox"), { target: { value: "Changed" } });
    await act(async () => fireEvent.click(within(r).getByRole("button", { name: "Save" })));
    fireEvent.click(within(r).getByRole("button", { name: "Delete comment by MV for Crozair Technicea" }));
    await act(async () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })));
    expect(h.complete).not.toHaveBeenCalled();
    expect(h.setMarks).not.toHaveBeenCalled();
    expect(h.saveCommitment).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.click(within(r).getByRole("button", { name: "Payment done for Crozair Technicea" }));
    const confirm = await screen.findByRole("dialog", { name: /Mark payment done\?/ });
    await act(async () => fireEvent.click(within(confirm).getByRole("button", { name: "Yes, move to Collection Logs" })));
    expect(h.complete).toHaveBeenCalledWith({ companyIds: [A], origin: "commitments" });
  });

  it("a company already in Collection Logs keeps its done status, and its comments their controls", () => {
    workspace({ done: { [A]: { label: "Payment done", at: new Date("2026-12-04T09:20:00Z"), byName: "MV" } }, markableIds: [B] });
    const r = row("Crozair Technicea");
    expect(r.getAttribute("data-payment")).toBe("done");
    expect(within(r).queryByRole("button", { name: /Payment done for/ })).toBeNull();
    expect(editBtns("Crozair Technicea")).toHaveLength(3);
  });

  it("the Escalations page's table (no comment editing) has no comment controls", () => {
    render(<CommitmentsTable rows={views} today="2026-12-09" showCommitments={false} />);
    expect(anyControl()).toHaveLength(0);
  });
});

describe("the page: Commitments page access with the commitments, decided on the server", () => {
  const page = async () => render(await CommitmentsPage());

  it("page access + Commitment Section: View → every comment, whatever the Tracker permissions or scope", async () => {
    h.caps = { "collection.commitments.page": true, "collection.commitments.view": true };
    await page();
    expect(editBtns("Crozair Technicea")).toHaveLength(3);
    expect(editBtns("A S Enterprises")).toHaveLength(1); // outside the viewer's (coordinator) scope
  });

  it("page access without Commitment Section: View → no controls", async () => {
    h.caps = { "collection.commitments.page": true, "collection.view": true, "collection.followup.write": true };
    await page();
    expect(anyControl()).toHaveLength(0);
  });
});

describe("the Collection Tracker is unchanged", () => {
  it("your own comments only, through the Tracker's actions, labelled as yours; no toast on edit; no author line on delete", async () => {
    h.edit.mockResolvedValue({ ok: true });
    h.del.mockResolvedValue({ ok: true });
    render(<TrackerComments companyName="Alpha Traders" history={[MINE_A, BH_A]} editorId={ME} />);
    expect(screen.queryAllByRole("button", { name: /^Edit/ })).toHaveLength(0); // the latest (BH's) isn't yours
    cleanup();
    render(<TrackerComments companyName="Alpha Traders" history={[MINE_A]} editorId={ME} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit your comment for Alpha Traders" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "New text" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(h.edit).toHaveBeenCalledWith({ id: "ca2", expectedNote: "Spoke to Huzeifa. Fund issue.", note: "New text" });
    expect(h.cEdit).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete your comment for Alpha Traders" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("[data-delete-comment-author]")).toBeNull();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Delete" })));
    expect(h.del).toHaveBeenCalledWith({ id: "ca2", partyName: "Alpha Traders", expectedNote: "Spoke to Huzeifa. Fund issue." });
    expect(h.cDel).not.toHaveBeenCalled();
  });

  it("one comment system: both pages' actions write through the same module; the Commitments table reuses the Tracker's controls", () => {
    const src = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
    const write = /from "@\/lib\/queries\/collection-comment-write"/;
    expect(src("app/(collection-module)/collection/actions.ts")).toMatch(write);
    expect(src("app/(collection-module)/collection/commitments/actions.ts")).toMatch(write);
    // Only that module updates a comment's text or records its edit or deletion.
    const writers = ["app/(collection-module)/collection/actions.ts", "app/(collection-module)/collection/commitments/actions.ts", "lib/queries/collection-comment-write.ts"]
      .filter((f) => /COMMENT_(EDITED|DELETED)_EVENT/.test(src(f)));
    expect(writers).toEqual(["lib/queries/collection-comment-write.ts"]);
    expect(src("components/collections/commitments-table.tsx")).toMatch(/import \{ EditComment, type CommentActions \} from "@\/components\/collections\/tracker-comments";/);
  });
});
