import { describe, it, expect } from "vitest";
import { COLLECTION_DONE_SOURCE, closureLabel, lineBalance, paiseText, planClosures, type UploadedLine } from "@/lib/collections/balances/closures";
import { buildBalancePlan, parseMoney } from "@/lib/collections/balances/plan";

// Which companies a confirmed upload moves between the Collection Tracker and Collection Logs. Pure rule.

const line = (companyId: string, debitPaise: number | null, creditPaise: number | null): UploadedLine => ({ companyId, debitPaise, creditPaise });

describe("a line's balance", () => {
  it("zero when both sides are zero, dash (read as 0) or blank, in any mix; anything else on either side is a balance", () => {
    expect(lineBalance(line("a", 0, 0))).toBe("zero");
    expect(lineBalance(line("a", 0, null))).toBe("zero");
    expect(lineBalance(line("a", null, 0))).toBe("zero");
    expect(lineBalance(line("a", null, null))).toBe("zero"); // both blank: the importer reads a blank cell as zero
    expect(lineBalance(line("a", 50000, 0))).toBe("non-zero");
    expect(lineBalance(line("a", 0, 50000))).toBe("non-zero");
    expect(lineBalance(line("a", -1000, 0))).toBe("non-zero"); // a negative is a balance
    expect(lineBalance(line("a", 1, 0))).toBe("non-zero"); // one paisa is not zero
    expect(lineBalance(line("a", 0.5, 0))).toBe("unknown"); // never a fraction of a paisa
  });
});

describe("planClosures — the examples table", () => {
  const open = new Set(["inLogs1", "inLogs2", "inLogs3", "inLogs4"]);
  const plan = planClosures(
    [
      line("tracker1", 0, 0), // Tracker, 0 / 0 → Logs
      line("tracker2", 0, 500000), // Tracker, Credit 5000 → Tracker
      line("tracker3", 250000, 0), // Tracker, Debit 2500 → Tracker
      line("inLogs1", 0, 500000), // Logs, Credit 5000 → Tracker
      line("inLogs2", 250000, 0), // Logs, Debit 2500 → Tracker
      line("inLogs3", 0, 0), // Logs, 0 / 0 → Logs
      line("inLogs4", 0, 0), // Logs, "-" / "-" (read as 0 / 0) → Logs
      line("unknown", 0.5, 0), // not whole paise (the plan never makes one) → nothing
    ],
    open,
  );
  it("moves exactly the companies the table says", () => {
    expect(plan.close.map((l) => l.companyId)).toEqual(["tracker1"]);
    expect(plan.reopen.map((l) => l.companyId)).toEqual(["inLogs1", "inLogs2"]);
    expect(plan.unchanged).toBe(4); // tracker2, tracker3, inLogs3, inLogs4
    expect(plan.unknown).toBe(1);
  });
  it("never looks at a company that is not in the upload", () => {
    const p = planClosures([line("tracker1", 100, 0)], open);
    expect(p.reopen).toEqual([]);
    expect(p.close).toEqual([]);
  });
  it("decides a repeated company once, by its first line", () => {
    const p = planClosures([line("x", 0, 0), line("x", 0, 0)], new Set());
    expect(p.close).toHaveLength(1);
  });
});

describe("planClosures — a logged company returns to the Tracker only on a non-zero Debit or Credit, however it got to Logs", () => {
  // inLogs* = in Collection Logs now: an open episode from the ₹0 rule, Collection Done or Payment Done — the plan
  // doesn't need to know which: every open episode is treated alike.
  const open = new Set(["inLogsZero", "inLogsDash", "inLogsBlank", "inLogsCredit", "inLogsDebit", "inLogsNegative", "inLogsAbsent"]);
  const plan = planClosures(
    [
      line("inLogsZero", 0, 0), // "0" / "0.00" → stays in Logs
      line("inLogsDash", 0, 0), // "-" / "–" (the importer reads a dash as 0) → stays in Logs
      line("inLogsBlank", null, 0), // a blank beside a zero → stays in Logs
      line("inLogsCredit", 0, 500000), // Credit 5000 → back to the Tracker
      line("inLogsDebit", 250000, 0), // Debit 2500 → back to the Tracker
      line("inLogsNegative", -1000, 0), // a negative is a balance → back to the Tracker
      line("tracker0", 0, 0), // in the Tracker, ₹0 / ₹0 → Logs (the ₹0 rule)
      line("trackerBal", 100, 0), // in the Tracker with a balance → stays
      line("unknown", 0.5, 0), // not whole paise (the plan never makes one) → nothing
      // inLogsAbsent is not in the file
    ],
    open,
  );
  it("1 + 2: a non-zero Debit or a non-zero Credit (a negative included) returns it", () => {
    expect(plan.reopen.map((l) => l.companyId)).toEqual(["inLogsCredit", "inLogsDebit", "inLogsNegative"]);
  });
  it("3 + 4: both zero — '0', '0.00', dashes or blanks — keeps it in Logs, with no second episode", () => {
    for (const id of ["inLogsZero", "inLogsDash", "inLogsBlank"]) {
      expect(plan.reopen.map((l) => l.companyId)).not.toContain(id);
      expect(plan.close.map((l) => l.companyId)).not.toContain(id);
    }
    expect(plan.close.map((l) => l.companyId)).toEqual(["tracker0"]); // only the Tracker company at ₹0 moves to Logs
    expect(plan.unchanged).toBe(4); // inLogsZero, inLogsDash, inLogsBlank, trackerBal
    expect(plan.unknown).toBe(1);
  });
  it("5: a logged company absent from the file stays in Logs; nothing outside the file is looked at", () => {
    expect([...plan.reopen, ...plan.close].map((l) => l.companyId)).not.toContain("inLogsAbsent");
    expect(planClosures([], open)).toEqual({ close: [], reopen: [], unchanged: 0, unknown: 0 });
  });
  it("no Logs → Tracker → Logs: a company at ₹0 in every upload stays where it is, upload after upload", () => {
    let inLogs = new Set(["x"]);
    for (let upload = 0; upload < 3; upload++) {
      const p = planClosures([line("x", 0, 0)], inLogs);
      expect([p.reopen.length, p.close.length, p.unchanged]).toEqual([0, 0, 1]);
      inLogs = new Set([...inLogs].filter((id) => !p.reopen.some((l) => l.companyId === id)));
    }
    expect(inLogs.has("x")).toBe(true);
  });
  it("a reopened company is never closed again by the same upload", () => {
    const p = planClosures([line("x", 100, 0), line("x", 0, 0)], new Set(["x"]));
    expect([p.reopen.length, p.close.length]).toEqual([1, 0]);
  });
});

describe("why a company is in Collection Logs, in a word", () => {
  it("Payment done (Commitments), Collection done (Tracker), or ₹0 balance (upload)", () => {
    expect(closureLabel("collection_done", COLLECTION_DONE_SOURCE.commitments)).toBe("Payment done");
    expect(closureLabel("collection_done", COLLECTION_DONE_SOURCE.tracker)).toBe("Collection done");
    expect(closureLabel("outstanding_zero", "tracker-balances-upload")).toBe("₹0 balance");
    expect(closureLabel("outstanding_zero", "tracker-balances-backfill")).toBe("₹0 balance");
  });
});

describe("dashes are the importer's zero", () => {
  it("a lone dash reads as ₹0; a minus sign on a number still means negative", () => {
    for (const d of ["-", " - ", "–", "—"]) expect(parseMoney(d)).toEqual({ kind: "ok", paise: 0 });
    expect(parseMoney("-500")).toEqual({ kind: "ok", paise: -50000 });
    expect(parseMoney("--")).toMatchObject({ kind: "error" });
    expect(parseMoney("- 5")).toMatchObject({ kind: "error" });
  });
  it("a row of dashes is a ₹0 / ₹0 line, matched and written like any other", () => {
    const companies = new Map([["deltaco", { id: "d", companyName: "Delta Co" }]]);
    const plan = buildBalancePlan([{ rowNo: 5, name: "Delta Co", debit: "-", credit: "-" }], companies, { debit: "-", credit: "-" });
    expect(plan.summary.verification.status).toBe("ok");
    expect(plan.toWrite.map((r) => [r.debitPaise, r.creditPaise])).toEqual([[0, 0]]);
    expect(lineBalance({ debitPaise: plan.toWrite[0]!.debitPaise, creditPaise: plan.toWrite[0]!.creditPaise })).toBe("zero");
  });
  it("a row with both cells blank is a ₹0 / ₹0 line (stored as 0.00 / 0.00: a stored line always carries a figure)", () => {
    const companies = new Map([["deltaco", { id: "d", companyName: "Delta Co" }], ["alphatraders", { id: "a", companyName: "Alpha Traders" }]]);
    const plan = buildBalancePlan(
      [
        { rowNo: 5, name: "Delta Co", debit: "", credit: "" },
        { rowNo: 6, name: "Alpha Traders", debit: "100", credit: "" },
      ],
      companies,
      { debit: "100", credit: "" },
    );
    expect(plan.summary.verification.status).toBe("ok");
    expect(plan.summary.rejected).toBe(0);
    expect(plan.toWrite.map((r) => [r.name, r.debitPaise, r.creditPaise])).toEqual([
      ["Delta Co", 0, 0],
      ["Alpha Traders", 10000, null],
    ]);
    expect(plan.toWrite[0]!.messages[0]!.text).toMatch(/both blank: read as ₹0 \/ ₹0/);
    expect(lineBalance(plan.toWrite[0]!)).toBe("zero");
  });

  it("a sheet with no amount on any row is refused as a whole — a misread layout never moves anyone", () => {
    const companies = new Map([["deltaco", { id: "d", companyName: "Delta Co" }]]);
    for (const total of [{ debit: "", credit: "" }, { debit: "0", credit: "0" }]) {
      const plan = buildBalancePlan([{ rowNo: 5, name: "Delta Co", debit: "", credit: "" }], companies, total);
      expect(plan.summary.verification.status).toBe("no-amounts");
    }
    // One real amount anywhere (even ₹0) is enough to trust the columns.
    expect(buildBalancePlan([{ rowNo: 5, name: "Delta Co", debit: "0", credit: "" }], companies, { debit: "0", credit: "" }).summary.verification.status).toBe("ok");
  });

  it("formatted amounts: grouping commas and a leading rupee sign; signs that would be a guess are refused", () => {
    expect(parseMoney("₹50,000")).toEqual({ kind: "ok", paise: 5000000 });
    expect(parseMoney("₹ 1,25,000.50")).toEqual({ kind: "ok", paise: 12500050 });
    expect(parseMoney("25,000.00")).toEqual({ kind: "ok", paise: 2500000 });
    expect(parseMoney("₹")).toMatchObject({ kind: "error" });
    expect(parseMoney("50000 Dr")).toMatchObject({ kind: "error" });
    expect(parseMoney("(500)")).toMatchObject({ kind: "error" });
  });
});

describe("paiseText", () => {
  it("exact numeric text", () => {
    expect([paiseText(0), paiseText(5), paiseText(123456), paiseText(-250), paiseText(null)]).toEqual(["0.00", "0.05", "1234.56", "-2.50", null]);
  });
});
