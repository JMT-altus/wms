import { beforeEach, describe, expect, it, vi } from "vitest";

// The marks server actions. setCompanyMarks: the capability is the mark's own and is checked before anything is read;
// only companies in the caller's scope are touched; "already in that state" and out-of-scope ids are counted as
// skipped, never written; the missing table (migration 0125 pending) is reported plainly; a NEW done mark is refused.
// completeCollection (Collection Done / Payment Done): collection.done.set first, then only in-scope companies not
// already in Collection Logs reach the one closure writer, with the caller's proof and where it was done. Session,
// grants, scope, the loader, the mark queries and the closure writer are mocked (the writer itself runs against
// Postgres in tests/integration/collection-done-closures.db.test.ts).
const h = vi.hoisted(() => ({
  caps: new Set<string>(),
  inScope: [] as string[],
  inLogs: [] as string[],
  closeCalls: [] as { actor: unknown; companyIds: string[]; origin: string }[],
  closeResult: null as null | { status: "ok"; closed: string[] } | { status: "not-installed" },
  writes: [] as string[],
  setOutcome: "set" as "set" | "already",
  clearOutcome: "cleared" as "cleared" | "none",
  throwMissing: false,
  revalidated: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => h.revalidated.push(p) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/auth/capability", () => ({
  requireCollectionCapability: async (key: string) => {
    if (!h.caps.has(key)) throw new Error("Forbidden");
    return { employeeId: "emp-asha", capability: key };
  },
}));
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => ({ kind: "all" }) }));
vi.mock("@/lib/collections/load", () => ({
  loadCollectionParties: async () => ({ connected: true, masterReady: true, parties: h.inScope.map((id) => ({ masterId: id, partyName: id, inLogs: h.inLogs.includes(id) })) }),
}));
vi.mock("@/lib/queries/collection-master", () => ({ isMissingTable: (e: unknown) => (e as { code?: string })?.code === "42P01" }));
vi.mock("@/lib/queries/collection-marks", () => ({
  setCompanyMark: async (_p: unknown, id: string, kind: string) => {
    if (h.throwMissing) throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
    h.writes.push(`set:${kind}:${id}`);
    return h.setOutcome;
  },
  clearCompanyMark: async (_p: unknown, id: string, kind: string) => {
    h.writes.push(`clear:${kind}:${id}`);
    return h.clearOutcome;
  },
}));

vi.mock("@/lib/queries/collection-closures-write", () => ({
  closeAsCollectionDone: async (actor: unknown, input: { companyIds: string[]; origin: string }) => {
    if (h.throwMissing) throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
    h.closeCalls.push({ actor, companyIds: [...input.companyIds], origin: input.origin });
    return h.closeResult ?? { status: "ok", closed: [...input.companyIds] };
  },
}));

import { completeCollection, setCompanyMarks } from "@/app/(collection-module)/collection/marks-actions";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

beforeEach(() => {
  h.caps = new Set(["collection.view", "collection.priority.set", "collection.done.set"]);
  h.inScope = [A, B];
  h.inLogs = [];
  h.closeCalls = [];
  h.closeResult = null;
  h.writes = [];
  h.setOutcome = "set";
  h.clearOutcome = "cleared";
  h.throwMissing = false;
  h.revalidated = [];
});

describe("setCompanyMarks", () => {
  it("priority needs collection.priority.set and done needs collection.done.set — refused before anything is written", async () => {
    h.caps = new Set(["collection.view", "collection.done.set"]);
    await expect(setCompanyMarks({ companyIds: [A], kind: "priority", active: true })).rejects.toThrow("Forbidden");
    h.caps = new Set(["collection.view", "collection.priority.set"]);
    await expect(setCompanyMarks({ companyIds: [A], kind: "done", active: true })).rejects.toThrow("Forbidden");
    await expect(setCompanyMarks({ companyIds: [A], kind: "done", active: false })).rejects.toThrow("Forbidden");
    expect(h.writes).toEqual([]);
  });

  it("refuses a malformed request without touching anything", async () => {
    expect((await setCompanyMarks({ companyIds: [], kind: "priority", active: true })).ok).toBe(false);
    expect((await setCompanyMarks({ companyIds: [A], kind: "priority", active: true, actorId: "x" })).ok).toBe(false);
    expect((await setCompanyMarks({ companyIds: ["nope"], kind: "done", active: true })).ok).toBe(false);
    expect(h.writes).toEqual([]);
  });

  it("marks every in-scope company once; an id outside the scope is skipped and never written", async () => {
    const res = await setCompanyMarks({ companyIds: [A, B, C, A], kind: "priority", active: true });
    expect(res).toEqual({ ok: true, updated: 2, skipped: 1 });
    expect(h.writes).toEqual([`set:priority:${A}`, `set:priority:${B}`]);
    expect(h.revalidated).toEqual(["/collection/tracker"]);
  });

  it("a company already in the requested state counts as skipped (no second episode), and nothing is revalidated for nothing", async () => {
    h.setOutcome = "already";
    expect(await setCompanyMarks({ companyIds: [A], kind: "priority", active: true })).toEqual({ ok: true, updated: 0, skipped: 1 });
    h.clearOutcome = "none";
    expect(await setCompanyMarks({ companyIds: [A], kind: "done", active: false })).toEqual({ ok: true, updated: 0, skipped: 1 });
    expect(h.writes).toEqual([`set:priority:${A}`, `clear:done:${A}`]);
    expect(h.revalidated).toEqual([]);
  });

  it("a NEW done mark (the old fade-only Collection Done) is refused after the permission check, writing nothing; undoing one still works", async () => {
    expect(await setCompanyMarks({ companyIds: [A], kind: "done", active: true })).toEqual({ ok: false, error: expect.stringMatching(/moves the company to Collection Logs/) });
    expect(h.writes).toEqual([]);
    expect(h.closeCalls).toEqual([]);
    expect(await setCompanyMarks({ companyIds: [A], kind: "done", active: false })).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(h.writes).toEqual([`clear:done:${A}`]);
  });

  it("reversing writes a clear, not a delete", async () => {
    expect(await setCompanyMarks({ companyIds: [B], kind: "priority", active: false })).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(h.writes).toEqual([`clear:priority:${B}`]);
  });

  it("before migration 0125 the missing table is reported plainly", async () => {
    h.throwMissing = true;
    expect(await setCompanyMarks({ companyIds: [A], kind: "priority", active: true })).toEqual({ ok: false, error: expect.stringMatching(/migration 0125/) });
  });
});

describe("completeCollection — Collection Done (Tracker) and Payment Done (Commitments)", () => {
  it("needs collection.done.set — refused before anything is read or written, whichever page it comes from", async () => {
    h.caps = new Set(["collection.view", "collection.priority.set", "collection.commitments.page", "collection.commitments.view"]);
    await expect(completeCollection({ companyIds: [A], origin: "tracker" })).rejects.toThrow("Forbidden");
    await expect(completeCollection({ companyIds: [A], origin: "commitments" })).rejects.toThrow("Forbidden");
    expect(h.closeCalls).toEqual([]);
  });

  it("refuses a malformed request without touching anything", async () => {
    expect((await completeCollection({ companyIds: [], origin: "tracker" })).ok).toBe(false);
    expect((await completeCollection({ companyIds: ["nope"], origin: "tracker" })).ok).toBe(false);
    expect((await completeCollection({ companyIds: [A], origin: "elsewhere" })).ok).toBe(false);
    expect((await completeCollection({ companyIds: [A], origin: "tracker", actorId: "someone-else" })).ok).toBe(false);
    expect(h.closeCalls).toEqual([]);
  });

  it("both pages use the same writer with the caller's own proof; only where it was done differs", async () => {
    expect(await completeCollection({ companyIds: [A], origin: "tracker" })).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(await completeCollection({ companyIds: [B], origin: "commitments" })).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(h.closeCalls).toEqual([
      { actor: { employeeId: "emp-asha", capability: "collection.done.set" }, companyIds: [A], origin: "tracker" },
      { actor: { employeeId: "emp-asha", capability: "collection.done.set" }, companyIds: [B], origin: "commitments" },
    ]);
    for (const path of ["/collection/tracker", "/collection/commitments", "/collection/logs", "/collection/dashboard"]) expect(h.revalidated).toContain(path);
  });

  it("only in-scope companies not already in Collection Logs reach the writer; repeats are sent once; the rest are skipped", async () => {
    h.inLogs = [B];
    expect(await completeCollection({ companyIds: [A, B, C, A], origin: "tracker" })).toEqual({ ok: true, updated: 1, skipped: 2 });
    expect(h.closeCalls.map((c) => c.companyIds)).toEqual([[A]]);
    h.closeCalls = [];
    expect(await completeCollection({ companyIds: [B, C], origin: "commitments" })).toEqual({ ok: true, updated: 0, skipped: 2 });
    expect(h.closeCalls).toEqual([]); // nothing to move: the writer is not called at all
  });

  it("a company someone else moved meanwhile (the one-open-episode index) counts as skipped, not as a second entry", async () => {
    h.closeResult = { status: "ok", closed: [A] };
    expect(await completeCollection({ companyIds: [A, B], origin: "tracker" })).toEqual({ ok: true, updated: 1, skipped: 1 });
  });

  it("before migration 0144 (or 0119) it says so and nothing is written", async () => {
    h.closeResult = { status: "not-installed" };
    expect(await completeCollection({ companyIds: [A], origin: "tracker" })).toEqual({ ok: false, error: expect.stringMatching(/migration 0144 is pending/) });
    h.closeResult = null;
    h.throwMissing = true;
    expect(await completeCollection({ companyIds: [A], origin: "commitments" })).toEqual({ ok: false, error: expect.stringMatching(/migration 0144 is pending/) });
    expect(h.revalidated).toEqual([]);
  });
});
