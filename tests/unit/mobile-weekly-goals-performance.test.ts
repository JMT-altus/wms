import { beforeEach, describe, expect, it, vi } from "vitest";

// The read-only mobile Performance Dashboard route, with its queries mocked. What is
// checked: it refuses an unsigned call before reading anything, and it asks exactly
// what the web dashboard page asks — the org-wide leaderboards and performers for
// everyone, the 8-week trend for the team (admin) or only for the signed-in person.
const h = vi.hoisted(() => ({
  auth: null as null | { ok: true; employee: Record<string, unknown> } | { ok: false; status: number; error: string },
  weekWiseTrend: vi.fn(),
  employeeRankings: vi.fn(),
  performerOf: vi.fn(),
  globalStarOf: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/mobile", () => ({ authenticateMobileRequest: async () => h.auth, MOBILE_CORS: {} }));
vi.mock("@/lib/queries/weekly-goals", () => ({
  weekWiseTrend: h.weekWiseTrend,
  employeeRankings: h.employeeRankings,
  performerOf: h.performerOf,
  globalStarOf: h.globalStarOf,
}));

import { GET } from "@/app/api/mobile/weekly-goals/performance/route";

const ME = { id: "11111111-1111-4111-8111-111111111111", name: "Asha", isAdmin: false };
const ADMIN = { id: "22222222-2222-4222-8222-222222222222", name: "Admin", isAdmin: true };
const call = () => GET(new Request("http://wms.test/api/mobile/weekly-goals/performance?emp=someone-else"));

beforeEach(() => {
  h.auth = { ok: true, employee: ME };
  h.weekWiseTrend.mockReset().mockResolvedValue([{ weekStart: "2026-11-23", avgPct: 40, goals: 3 }]);
  h.employeeRankings.mockReset().mockImplementation(async (p: string) => [{ employeeId: "x", employeeName: `Top ${p}`, goals: 2, completed: 1, avgPct: 70 }]);
  h.performerOf.mockReset().mockImplementation(async (p: string) => ({ employeeId: "x", employeeName: `Top ${p}`, goals: 2, completed: 1, avgPct: 70 }));
  h.globalStarOf.mockReset().mockResolvedValue({ employeeId: "x", employeeName: "Star", tasksDone: 9, goalsDone: 2, onTimePct: 80, goalsAvgPct: 70, presentDays: 20, incentivesWon: 1, score: 30 });
});

describe("GET /api/mobile/weekly-goals/performance", () => {
  it("refuses an unsigned call before reading anything", async () => {
    h.auth = { ok: false, status: 401, error: "missing-token" };
    expect((await call()).status).toBe(401);
    expect(h.weekWiseTrend).not.toHaveBeenCalled();
    expect(h.employeeRankings).not.toHaveBeenCalled();
  });

  it("a non-admin gets their own 8-week trend (never someone else's), and the org-wide boards", async () => {
    const body = await (await call()).json();
    expect(h.weekWiseTrend).toHaveBeenCalledWith({ weeks: 8, employeeId: ME.id });
    expect(body.trendScope).toBe("Your");
    expect(h.employeeRankings.mock.calls.map((c) => c[0])).toEqual(["week", "month", "year"]);
    expect(h.performerOf.mock.calls.map((c) => c[0])).toEqual(["week", "month", "year"]);
    expect(h.globalStarOf).toHaveBeenCalledWith("month");
    expect(body.rankings.month[0].employeeName).toBe("Top month");
    expect(body.performers.year.employeeName).toBe("Top year");
    expect(body.starOfMonth.employeeName).toBe("Star");
    expect(body.trend[0]).toEqual({ weekStart: "2026-11-23", avgPct: 40, goals: 3, label: "23/11/26" });
  });

  it("an admin gets the team's trend", async () => {
    h.auth = { ok: true, employee: ADMIN };
    const body = await (await call()).json();
    expect(h.weekWiseTrend).toHaveBeenCalledWith({ weeks: 8, employeeId: undefined });
    expect(body.trendScope).toBe("Team");
  });
});
