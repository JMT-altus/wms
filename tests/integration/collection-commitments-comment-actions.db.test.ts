import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests (in-memory PGlite; the tables from migrations 0110, 0114, 0117, 0119, 0125 and 0144 themselves)
// of Edit and Delete on the Collection COMMITMENTS page: the people allotted to that page (collection.commitments.page
// with collection.commitments.view — explicit grants only) may edit and delete ANY comment it shows, through
// editCommitmentComment / deleteCommitmentComment and the one shared comment write path. Proven here with the real
// page, the real actions and the real capability resolver over real grant rows: everyone else is refused on the
// server; only comments the page shows (a company with a recorded commitment, under that company) can be changed; an
// edit keeps the author and the date and time and records who edited it; a delete is soft and never touches the
// commitment; Payment Done / Collection Logs are unchanged; and the Collection Tracker's own rule (your own comments
// only) is unchanged. Mocked: who is signed in (made-up test addresses) and their scope. Nothing here can reach a
// shared or production database.
type Me = { id: string; isAdmin: boolean; isActive: boolean; email: string; name: string; departmentId: null };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me, claims: null as null | { email?: string; email_verified?: boolean } };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => ({ kind: "all" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({
  get db() {
    if (!h.db) throw new Error("test database not ready");
    return h.db;
  },
}));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => h.me,
  requireAdmin: async () => {
    if (!h.me?.isActive || !h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));
vi.mock("@/lib/auth/session", () => ({ readSession: async () => h.claims }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
// The page's client part is stubbed by name, so the page's props can be read without loading the browser components.
vi.mock("@/components/collections/commitments-workspace", () => ({ CommitmentsWorkspace: function CommitmentsWorkspace() { return null; } }));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import type { CommitmentView } from "@/components/collections/commitments-table";

const sqlOf = (n: string) => readFileSync(resolve(__dirname, "../../db/migrations", n), "utf8");
type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
let tracker: typeof import("@/app/(collection-module)/collection/actions");
let commitments: typeof import("@/app/(collection-module)/collection/commitments/actions");
let marks: typeof import("@/app/(collection-module)/collection/marks-actions");
let followups: typeof import("@/lib/queries/collection-followups");
let CommitmentsPage: (typeof import("@/app/(collection-module)/collection/commitments/page"))["default"];

// Admin status never implies the sensitive Commitments keys (an admin does get the ordinary Tracker keys). `allotted`
// is NOT an admin: it has the Collection module and ONLY the two Commitments keys — no Tracker permission at all — to
// show those two are what decide.
const people = {
  allotted: { name: "Allotted MV", admin: false, grants: ["collection.commitments.page", "collection.commitments.view"] },
  writer: { name: "Writer One", admin: true, grants: ["collection.view", "collection.followup.write", "collection.done.set"] },
  other: { name: "Writer Two", admin: true, grants: ["collection.view", "collection.followup.write"] },
  pageOnly: { name: "Page Only", admin: true, grants: ["collection.commitments.page"] },
  viewOnly: { name: "View Only", admin: true, grants: ["collection.commitments.view"] },
};
type Who = keyof typeof people;
const E = {} as Record<Who, string>;
const as = (k: Who) => {
  const email = `${k.toLowerCase()}@example.test`;
  h.me = { id: E[k], isAdmin: people[k].admin, isActive: true, email, name: people[k].name, departmentId: null };
  h.claims = { email, email_verified: true };
};
const co: Record<string, string> = {};
const cm: Record<string, string> = {};

async function comment(key: string, who: Who, company: string, note: string, at: string) {
  cm[key] = (await pg.query<{ id: string }>(
    `insert into collection_followups (party_name, note, created_by_id, created_at) values ($1, $2, $3, $4) returning id`,
    [company, note, E[who], at],
  )).rows[0]!.id;
}
const snapshot = async (table: string) => (await pg.query(`select * from ${table} order by 1`)).rows;
const fingerprint = async (table: string) =>
  (await pg.query<{ n: number; h: string | null }>(`select count(*)::int n, md5(string_agg(x::text, ',' order by x::text)) h from ${table} x`)).rows[0]!;
const fingerprints = async () => ({
  followups: await fingerprint("collection_followups"),
  commitments: await fingerprint("collection_commitments"),
  closures: await fingerprint("collection_closures"),
  events: await fingerprint("employee_events"),
});

function findProps(node: ReactNode, name: string): Record<string, unknown> | null {
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<Record<string, unknown> & { children?: ReactNode }>;
  const t = el.type as { name?: string; displayName?: string };
  if (typeof el.type === "function" && (t.displayName === name || t.name === name)) return el.props;
  const kids = el.props.children;
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const f = findProps(k as ReactNode, name);
    if (f) return f;
  }
  return null;
}
type PageProps = { rows: CommitmentView[]; canEditComments: boolean; markableIds: string[] };
/** What the real Commitments page hands its table, for the signed-in person. */
async function page(): Promise<PageProps> {
  const p = findProps(await CommitmentsPage(), "CommitmentsWorkspace");
  if (!p) throw new Error("the Commitments page did not render its workspace");
  return p as unknown as PageProps;
}
const commentsOn = async (company: string) => (await page()).rows.find((r) => r.companyName === company)!.comments;
const trackerNotes = async (company: string) =>
  (await followups.listFollowUps()).entries.filter((e) => e.partyName === company && e.note).map((e) => e.note);

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    fieldPermissionGrants: schema.fieldPermissionGrants,
    employeeEvents: schema.employeeEvents,
    collectionMasterImports: schema.collectionMasterImports,
    collectionMasterCompanies: schema.collectionMasterCompanies,
  });
  pg = made.pg;
  h.db = made.db;
  for (const m of [
    "0110_collection_followups.sql",
    "0114_collection_commitments.sql",
    "0117_collection_balances.sql",
    "0119_collection_closures.sql",
    "0125_collection_company_marks.sql",
    "0144_collection_done_closures.sql",
  ]) await pg.exec(sqlOf(m));
  for (const k of Object.keys(people) as Who[]) {
    E[k] = (await pg.query<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', $3) returning id`, [people[k].name, `${k.toLowerCase()}@example.test`, people[k].admin])).rows[0]!.id;
    if (!people[k].admin) await pg.query(`insert into module_access_grants (module_id, subject_type, subject_id, allowed) values ('collection', 'employee', $1, true)`, [E[k]]);
    for (const key of people[k].grants) {
      await pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ($1, 'employee', $2, true)`, [key, E[k]]);
    }
  }
  for (const name of ["Alpha Traders", "Beta Works", "Gamma Ltd"]) {
    co[name] = (await pg.query<{ id: string }>(`insert into collection_master_companies (company_name, name_key, coordinator_label) values ($1, $2, 'BHAVISHA') returning id`, [name, name.toLowerCase()])).rows[0]!.id;
  }
  // Alpha and Beta have commitments (they are on the Commitments page); Gamma has none (Tracker only).
  for (const name of ["Alpha Traders", "Beta Works"]) {
    await pg.query(`insert into collection_commitments (company_id, committed_amount, committed_date, recorded_by_id) values ($1, 145730, '2026-11-03', $2)`, [co[name], E.other]);
  }
  await comment("writerA", "writer", "Alpha Traders", "Spoke to Huzeifa. Fund issue.", "2026-12-03T10:02:00Z");
  await comment("otherA", "other", "Alpha Traders", "Cheque date 3/11 of Rs. 63k.", "2026-11-03T07:20:00Z");
  await comment("otherB", "other", "Beta Works", "wa msg sent for balance payment", "2026-11-18T09:07:00Z");
  await comment("writerG", "writer", "Gamma Ltd", "Tracker-only company note", "2026-11-20T09:00:00Z");
  tracker = await import("@/app/(collection-module)/collection/actions");
  commitments = await import("@/app/(collection-module)/collection/commitments/actions");
  marks = await import("@/app/(collection-module)/collection/marks-actions");
  followups = await import("@/lib/queries/collection-followups");
  CommitmentsPage = (await import("@/app/(collection-module)/collection/commitments/page")).default;
}, 180_000);
afterAll(async () => {
  await pg?.close();
});

describe("who the Commitments page offers Edit / Delete to", () => {
  it("the allotted people (page access + Commitment Section: View) — even with no Tracker permission at all", async () => {
    as("allotted");
    const p = await page();
    expect(p.canEditComments).toBe(true);
    expect(p.rows.map((r) => r.companyName).sort()).toEqual(["Alpha Traders", "Beta Works"]);
    expect((await commentsOn("Alpha Traders")).map((c) => [c.note, c.createdById])).toEqual([
      ["Spoke to Huzeifa. Fund issue.", E.writer],
      ["Cheque date 3/11 of Rs. 63k.", E.other],
    ]);
  });

  it("page access without the commitments: read-only; without page access: no page at all", async () => {
    as("pageOnly");
    expect((await page()).canEditComments).toBe(false);
    as("viewOnly");
    await expect(CommitmentsPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("the server refuses everything else — nothing changes", () => {
  it("without page access or without the commitments, or nobody signed in", async () => {
    const before = await fingerprints();
    const edit = { id: cm.otherA!, companyId: co["Alpha Traders"]!, expectedNote: "Cheque date 3/11 of Rs. 63k.", note: "Hijacked" };
    const del = { id: cm.otherA!, companyId: co["Alpha Traders"]!, expectedNote: "Cheque date 3/11 of Rs. 63k." };
    for (const who of ["pageOnly", "viewOnly", "writer", "other"] as Who[]) {
      as(who);
      await expect(commitments.editCommitmentComment(edit)).rejects.toThrow(/Forbidden/);
      await expect(commitments.deleteCommitmentComment(del)).rejects.toThrow(/Forbidden/);
    }
    h.me = null;
    h.claims = null;
    await expect(commitments.editCommitmentComment(edit)).rejects.toThrow();
    await expect(commitments.deleteCommitmentComment(del)).rejects.toThrow();
    expect(await fingerprints()).toEqual(before);
  });

  it("only comments the page shows, under the company they are shown with; no author or time from the browser", async () => {
    const before = await fingerprints();
    as("allotted");
    const NOT_EDIT = { ok: false, error: "That comment isn't on the Commitments page for this company, so nothing was changed." };
    const NOT_DELETE = { ok: false, error: "That comment isn't on the Commitments page for this company, so nothing was deleted." };
    // A company with no commitment isn't on the page: its comments can't be changed here (with its own id or another's).
    expect(await commitments.editCommitmentComment({ id: cm.writerG, companyId: co["Gamma Ltd"], expectedNote: "Tracker-only company note", note: "x" })).toEqual(NOT_EDIT);
    expect(await commitments.deleteCommitmentComment({ id: cm.writerG, companyId: co["Alpha Traders"], expectedNote: "Tracker-only company note" })).toEqual(NOT_DELETE);
    // A comment sent with another listed company's id.
    expect(await commitments.editCommitmentComment({ id: cm.otherB, companyId: co["Alpha Traders"], expectedNote: "wa msg sent for balance payment", note: "x" })).toEqual(NOT_EDIT);
    expect(await commitments.deleteCommitmentComment({ id: cm.otherA, companyId: co["Beta Works"], expectedNote: "Cheque date 3/11 of Rs. 63k." })).toEqual(NOT_DELETE);
    // Extra fields are rejected outright.
    expect((await commitments.editCommitmentComment({ id: cm.otherA, companyId: co["Alpha Traders"], expectedNote: "Cheque date 3/11 of Rs. 63k.", note: "x", createdById: E.allotted })).ok).toBe(false);
    expect((await commitments.deleteCommitmentComment({ id: cm.otherA, companyId: co["Alpha Traders"], expectedNote: "Cheque date 3/11 of Rs. 63k.", createdAt: "2026-01-01" })).ok).toBe(false);
    // Text changed since it was opened: nothing is overwritten.
    expect(await commitments.editCommitmentComment({ id: cm.otherA, companyId: co["Alpha Traders"], expectedNote: "stale text", note: "x" })).toEqual({
      ok: false,
      error: "This comment was changed by someone else after you opened it. Nothing was saved — reload to see the latest text.",
    });
    expect(await fingerprints()).toEqual(before);
  });

  it("the Collection Tracker's own rule is unchanged: your own comments only, there", async () => {
    const before = await fingerprints();
    as("other");
    expect(await tracker.editFollowUpComment({ id: cm.writerA, expectedNote: "Spoke to Huzeifa. Fund issue.", note: "x" })).toEqual({ ok: false, error: "You can only edit your own comments." });
    expect(await tracker.deleteFollowUpComment({ id: cm.writerA, partyName: "Alpha Traders", expectedNote: "Spoke to Huzeifa. Fund issue." })).toEqual({ ok: false, error: "You can only delete your own comments." });
    // The allotted person has no Tracker comment permission, so the Tracker's actions refuse them outright.
    as("allotted");
    await expect(tracker.editFollowUpComment({ id: cm.writerA, expectedNote: "Spoke to Huzeifa. Fund issue.", note: "x" })).rejects.toThrow(/Forbidden/);
    await expect(tracker.deleteFollowUpComment({ id: cm.writerA, partyName: "Alpha Traders", expectedNote: "Spoke to Huzeifa. Fund issue." })).rejects.toThrow(/Forbidden/);
    expect(await fingerprints()).toEqual(before);
  });
});

describe("editing someone else's comment from the Commitments page", () => {
  it("changes only the text; the author and the date and time stay; the edit is audited with who did it, from where", async () => {
    as("allotted");
    const [before] = (await commentsOn("Alpha Traders")).filter((c) => c.id === cm.writerA);
    const commitmentRows = await snapshot("collection_commitments");
    expect(await commitments.editCommitmentComment({ id: cm.writerA, companyId: co["Alpha Traders"], expectedNote: "Spoke to Huzeifa. Fund issue.", note: "Spoke to Huzeifa. Fund issue. Will settle." })).toEqual({ ok: true });
    const [after] = (await commentsOn("Alpha Traders")).filter((c) => c.id === cm.writerA);
    expect(after).toMatchObject({ note: "Spoke to Huzeifa. Fund issue. Will settle.", createdById: E.writer, createdByName: "Writer One", editedByName: "Allotted MV" });
    expect(after!.createdAt.toISOString()).toBe(before!.createdAt.toISOString());
    expect(after!.editedAt).toBeInstanceOf(Date);
    const events = (await pg.query<{ employee_id: string; actor_id: string; from_value: Record<string, unknown>; to_value: Record<string, unknown> }>(
      `select employee_id, actor_id, from_value, to_value from employee_events where event_type = 'collection_comment_edited' and to_value->>'followupId' = $1`,
      [cm.writerA],
    )).rows;
    expect(events).toEqual([
      {
        employee_id: E.allotted,
        actor_id: E.allotted,
        from_value: { followupId: cm.writerA, partyName: "Alpha Traders", note: "Spoke to Huzeifa. Fund issue.", via: "collection-commitments" },
        to_value: { followupId: cm.writerA, note: "Spoke to Huzeifa. Fund issue. Will settle." },
      },
    ]);
    // One comment system: the Tracker shows the same edited text.
    expect(await trackerNotes("Alpha Traders")).toContain("Spoke to Huzeifa. Fund issue. Will settle.");
    expect((await pg.query(`select created_by_id from collection_followups where id = $1`, [cm.writerA])).rows).toEqual([{ created_by_id: E.writer }]);
    expect(await snapshot("collection_commitments")).toEqual(commitmentRows);
    // The same edit again saves nothing more.
    expect(await commitments.editCommitmentComment({ id: cm.writerA, companyId: co["Alpha Traders"], expectedNote: "Spoke to Huzeifa. Fund issue.", note: "Spoke to Huzeifa. Fund issue. Will settle." })).toEqual({ ok: true });
    expect((await pg.query(`select count(*)::int n from employee_events where event_type = 'collection_comment_edited'`)).rows).toEqual([{ n: 1 }]);
  });
});

describe("deleting someone else's comment from the Commitments page", () => {
  it("is soft, hides it on every screen, and leaves the commitment exactly as it was", async () => {
    as("allotted");
    const commitmentRows = await snapshot("collection_commitments");
    const row = async () => (await page()).rows.find((r) => r.companyName === "Beta Works")!;
    const before = await row();
    expect(before.comments.map((c) => c.id)).toEqual([cm.otherB]);
    expect(await commitments.deleteCommitmentComment({ id: cm.otherB, companyId: co["Beta Works"], expectedNote: "wa msg sent for balance payment" })).toEqual({ ok: true });
    const after = await row();
    expect(after.comments).toEqual([]);
    expect({ ...after, comments: [] }).toEqual({ ...before, comments: [] }); // amount, date, person, confirmation: unchanged
    expect(await trackerNotes("Beta Works")).toEqual([]);
    expect(await snapshot("collection_commitments")).toEqual(commitmentRows);
    // Soft: the follow-up row is still there, unchanged; the deletion records who did it, from where, and the author.
    expect((await pg.query(`select note, created_by_id from collection_followups where id = $1`, [cm.otherB])).rows).toEqual([{ note: "wa msg sent for balance payment", created_by_id: E.other }]);
    const events = (await pg.query<{ actor_id: string; from_value: Record<string, unknown> }>(
      `select actor_id, from_value from employee_events where event_type = 'collection_comment_deleted' and to_value->>'followupId' = $1`,
      [cm.otherB],
    )).rows;
    expect(events).toEqual([{ actor_id: E.allotted, from_value: expect.objectContaining({ createdById: E.other, note: "wa msg sent for balance payment", via: "collection-commitments" }) }]);
    // Deleting it again changes nothing; editing it is refused.
    const fp = await fingerprints();
    expect(await commitments.deleteCommitmentComment({ id: cm.otherB, companyId: co["Beta Works"], expectedNote: "wa msg sent for balance payment" })).toEqual({ ok: true });
    expect(await commitments.editCommitmentComment({ id: cm.otherB, companyId: co["Beta Works"], expectedNote: "wa msg sent for balance payment", note: "x" })).toEqual({ ok: false, error: "That comment has been deleted, so it can't be edited." });
    expect(await fingerprints()).toEqual(fp);
  });
});

describe("Payment Done and Collection Logs are unchanged by comment edits and deletes", () => {
  it("a company moved to Collection Logs stays there, with the same closure and commitment", async () => {
    as("writer");
    expect(await marks.completeCollection({ companyIds: [co["Alpha Traders"]], origin: "commitments" })).toEqual({ ok: true, updated: 1, skipped: 0 });
    as("allotted");
    const p0 = await page();
    expect(p0.rows.map((r) => r.companyName)).not.toContain("Alpha Traders"); // moved: no longer a pending commitment
    const closures = await snapshot("collection_closures");
    const commitmentRows = await snapshot("collection_commitments");
    expect(await commitments.editCommitmentComment({ id: cm.otherA, companyId: co["Alpha Traders"], expectedNote: "Cheque date 3/11 of Rs. 63k.", note: "Cheque cleared." })).toEqual({ ok: true });
    expect(await commitments.deleteCommitmentComment({ id: cm.otherA, companyId: co["Alpha Traders"], expectedNote: "Cheque cleared." })).toEqual({ ok: true });
    expect(await snapshot("collection_closures")).toEqual(closures);
    expect(await snapshot("collection_commitments")).toEqual(commitmentRows);
    const p1 = await page();
    expect(p1.rows.map((r) => r.companyName)).toEqual(p0.rows.map((r) => r.companyName));
    expect(p1.markableIds).toEqual(p0.markableIds);
    expect(p1.rows.map((r) => [r.companyName, r.amount, r.committedDate])).toEqual(p0.rows.map((r) => [r.companyName, r.amount, r.committedDate]));
  });
});
