import { describe, expect, it } from "vitest";
import { parseAttlog } from "@/lib/biometric/parse";
import { planPunch } from "@/lib/biometric/plan";

const now = new Date("2026-12-22T12:00:00Z");
const at = (hhmm: string) => new Date(`2026-12-22T${hhmm}:00+05:30`);

describe("parseAttlog", () => {
  it("reads tab or space separated lines in the office time zone, oldest first", () => {
    const r = parseAttlog("4\t2026-12-22 18:36:30\t1\t15\r\n7 2026-12-22 09:00:05\n", "Asia/Kolkata", now);
    expect(r.unreadable).toBe(0);
    expect(r.punches.map((p) => [p.pin, p.punchedAt.toISOString()])).toEqual([
      ["7", "2026-12-22T03:30:05.000Z"],
      ["4", "2026-12-22T13:06:30.000Z"],
    ]);
  });
  it("counts, and never guesses, a bad line", () => {
    const body = ["4 2026-12-22 99:99:99", "4 2026-02-30 09:00:00", "4 2019-01-01 09:00:00", "4 2027-01-01 09:00:00", "x;y 2026-12-22 09:00:00", "junk"].join("\n");
    expect(parseAttlog(body, "Asia/Kolkata", now)).toEqual({ punches: [], unreadable: 6 });
  });
});

describe("planPunch: first in, last out", () => {
  const dev = (t: string) => ({ loggedAt: at(t), source: "device" });
  const self = (t: string) => ({ loggedAt: at(t), source: "self" });

  it("first punch is in, the next is out, a later one moves out", () => {
    expect(planPunch({}, at("09:00")).set).toEqual({ in: at("09:00") });
    expect(planPunch({ in: dev("09:00") }, at("13:00")).set).toEqual({ out: at("13:00") });
    expect(planPunch({ in: dev("09:00"), out: dev("13:00") }, at("18:00")).set).toEqual({ out: at("18:00") });
  });
  it("a second touch within a minute is one tap", () => {
    expect(planPunch({ in: dev("09:00") }, new Date(at("09:00").getTime() + 30_000)).outcome).toBe("duplicate_tap");
  });
  it("a late-arriving earlier punch becomes in, and the old in becomes out", () => {
    expect(planPunch({ in: dev("13:00") }, at("09:00")).set).toEqual({ in: at("09:00"), out: at("13:00") });
    expect(planPunch({ in: dev("13:00"), out: dev("18:00") }, at("09:00")).set).toEqual({ in: at("09:00") });
    expect(planPunch({ in: dev("09:00"), out: dev("18:00") }, at("13:00")).outcome).toBe("not_needed");
  });
  it("never moves a punch made in the app or by HR", () => {
    expect(planPunch({ in: self("09:30") }, at("09:00"))).toEqual({ outcome: "not_needed", set: {} });
    expect(planPunch({ in: self("09:00"), out: self("17:00") }, at("18:00"))).toEqual({ outcome: "not_needed", set: {} });
    expect(planPunch({ out: self("17:00") }, at("18:00"))).toEqual({ outcome: "not_needed", set: {} });
  });
});
