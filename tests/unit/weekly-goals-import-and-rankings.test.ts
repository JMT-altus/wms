// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

const h = vi.hoisted(() => ({
  isAdmin: true,
  roster: [] as { id: string; name: string; email: string }[],
  inserted: [] as { employeeId: string; client: string | null }[],
  wheres: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/auth/current", () => ({
  requireUser: async () => ({ id: "me", isAdmin: h.isAdmin }),
  requireAdmin: async () => ({ id: "me", isAdmin: true }),
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/weekly-goals/mutations", () => ({ nextPosition: async () => 1 }));
vi.mock("@/lib/queries/departments", () => ({ employeeIdsInDepartments: async () => [] }));
vi.mock("@/lib/db", () => {
  // Every query chain records its filter and resolves to the roster.
  const chain = (): unknown => {
    const p: unknown = new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === "then") return (ok: (v: unknown) => unknown) => Promise.resolve(h.roster).then(ok);
          if (key === "where") return (w: unknown) => (h.wheres.push(w), p);
          return () => p;
        },
      },
    );
    return p;
  };
  return {
    db: {
      select: () => chain(),
      insert: () => ({ values: async (v: typeof h.inserted) => void h.inserted.push(...v) }),
    },
  };
});

import { importWeeklyGoals } from "@/app/(app)/weekly-goals/actions";
import { employeeRankings, globalRankings } from "@/lib/queries/weekly-goals";

const csv = (text: string) => {
  const f = new FormData();
  f.set("file", new File([text], "goals.csv", { type: "text/csv" }));
  f.set("weekStart", "2026-12-28");
  f.set("employeeId", "in-view");
  return f;
};

beforeEach(() => {
  h.isAdmin = true;
  h.roster = [{ id: "asha", name: "Asha Rao", email: "asha@example.com" }];
  h.inserted = [];
  h.wheres = [];
});

describe("weekly goals import: the Employee column", () => {
  it("skips a row naming someone who isn't found, instead of giving it to the person in view", async () => {
    const res = await importWeeklyGoals(csv("Employee,Client\nAsha Rao,A\nNobody Here,B\n,C\n"));
    expect(h.inserted.map((g) => [g.employeeId, g.client])).toEqual([
      ["asha", "A"],
      ["in-view", "C"], // no name in the row: the person in view, as before
    ]);
    expect(res).toMatchObject({ ok: true, imported: 2, skipped: 1 });
    expect(res.ok && res.warnings).toEqual([expect.stringContaining('"Nobody Here" not found')]);
  });
});

describe("weekly goals rankings: future weeks", () => {
  // Wednesday 16 Dec 2026, IST: the current week starts Monday the 14th.
  const now = new Date("2026-12-16T06:00:00Z");
  const params = () => h.wheres.map((w) => new PgDialect().sqlToQuery(w as SQL).params);

  it.each([
    ["week", "2026-12-14"],
    ["month", "2026-12-01"],
    ["year", "2026-01-01"],
  ] as const)("the %s leaderboard stops at the current week", async (period, start) => {
    h.roster = [];
    await employeeRankings(period, now);
    expect(params()).toEqual([[start, "2026-12-14"]]);
  });

  it("Star of the Month counts goals only up to the current week", async () => {
    h.roster = [];
    await globalRankings("month", now);
    expect(params()).toContainEqual(["2026-12-01", "2026-12-14"]);
  });
});
