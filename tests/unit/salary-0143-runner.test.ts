import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import * as R from "@/scripts/incentive-runner/addonly";
import { applyStep } from "@/scripts/incentive-runner/cli";
import { approvalProblem } from "@/scripts/incentive-runner/flow";
import { execOf } from "@/scripts/incentive-runner/session";
import * as c40 from "@/scripts/incentive-0140/core";
import * as c43 from "@/scripts/salary-0143/core";
import { plainStatementSavepoints } from "../integration/_plain-savepoints";

// Migration 0143's pinned runner (scripts/salary-0143) WITHOUT a database, so it is checked on every test run: the
// approvals, the production target, postgres.js's own savepoint required before anything runs, and the shared engine
// with a migration that adds no trigger to an existing table. Nothing here connects to anything; cli.ts's main() is
// never called.

const S43 = c43.SPEC;
const P = c43.SPEC.pins;
const MIGRATION = "CREATE TABLE never_run (n int);";
const target = { id: "0143", fingerprint: R.PRODUCTION_FINGERPRINT, pins: P };

/** A connection that declares no savepoint, recording every statement it is asked to run. */
const bareRecording = (calls: string[]): R.Exec => ({
  query: async (t) => {
    calls.push(t);
    return [];
  },
  exec: async (t) => {
    calls.push(t);
  },
});
/** A stand-in for a postgres.js transaction (session.ts wires its own savepoint over it); records what is sent. */
const nativeRecording = (calls: string[]) => {
  const tx = {
    unsafe: async (sql: string) => {
      calls.push(sql);
      return [];
    },
    savepoint: async (cb: (sp: unknown) => Promise<unknown>) => cb(tx),
  };
  return execOf(tx as unknown as postgres.TransactionSql);
};

describe("0143's approvals: the production fingerprint, and the hash typed twice", () => {
  it("every mode needs --expect-fingerprint to be production's", () => {
    for (const mode of ["preflight", "verify", "apply", "rollback"] as const) {
      expect(approvalProblem({}, {}, { ...target, mode })).toBe(`--expect-fingerprint must be ${R.PRODUCTION_FINGERPRINT}`);
      expect(approvalProblem({ "expect-fingerprint": "0000000000" }, {}, { ...target, mode })).toBe(`--expect-fingerprint must be ${R.PRODUCTION_FINGERPRINT}`);
    }
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT }, {}, { ...target, mode: "preflight" })).toBeNull();
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT }, {}, { ...target, mode: "verify" })).toBeNull();
  });
  it("apply: --commit, and the pinned migration sha256 in BOTH --expect-sha256-0143 and APPROVE_0143 — never one alone, never another hash", () => {
    const fp = { "expect-fingerprint": R.PRODUCTION_FINGERPRINT };
    const refusal = "--expect-sha256-0143 and APPROVE_0143 must both equal the pinned migration sha256";
    expect(approvalProblem(fp, {}, { ...target, mode: "apply" })).toMatch(/this runner only commits/);
    expect(approvalProblem({ ...fp, commit: true }, {}, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0143": P.migration }, {}, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true }, { APPROVE_0143: P.migration }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0143": P.rollback }, { APPROVE_0143: P.rollback }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0143": P.migration }, { APPROVE_0142: P.migration }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0143": P.migration }, { APPROVE_0143: P.migration }, { ...target, mode: "apply" })).toBeNull();
  });
  it("rollback: --check (read only), or --commit with the pinned ROLLBACK sha256 in both --expect-sha256-rollback and APPROVE_0143_ROLLBACK", () => {
    const fp = { "expect-fingerprint": R.PRODUCTION_FINGERPRINT };
    const refusal = "--expect-sha256-rollback and APPROVE_0143_ROLLBACK must both equal the pinned rollback sha256";
    expect(approvalProblem(fp, {}, { ...target, mode: "rollback" })).toBe("choose --check (read only) or --commit");
    expect(approvalProblem({ ...fp, check: true }, {}, { ...target, mode: "rollback" })).toBeNull();
    expect(approvalProblem({ ...fp, commit: true }, {}, { ...target, mode: "rollback" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-rollback": P.migration }, { APPROVE_0143_ROLLBACK: P.migration }, { ...target, mode: "rollback" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-rollback": P.rollback }, { APPROVE_0143_ROLLBACK: P.rollback }, { ...target, mode: "rollback" })).toBeNull();
  });
});

describe("0143's target: production's exact fingerprint on a Supabase host, or nothing", () => {
  it("any other database is refused before a connection is opened — and the URL is never repeated", () => {
    for (const url of ["postgres://runner:not-a-secret@127.0.0.1:55441/postgres", "postgres://someone:not-a-secret@db.example.supabase.co:5432/postgres", "postgres://someone:not-a-secret@db.example.supabase.co:6543/other"]) {
      let message = "";
      try {
        R.assertProduction(url);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(new RegExp(`^target fingerprint [0-9a-f]{10} is not production \\(${R.PRODUCTION_FINGERPRINT}\\)$`));
      expect(message).not.toContain("not-a-secret");
    }
    expect(() => R.assertProduction("not a url")).toThrow("the connection URL can't be read (not shown)");
  });
});

describe("0143's production apply step: postgres.js's own savepoint, checked before anything runs", () => {
  it("written-out savepoints (PGlite's kind) and a connection with none are refused — not one statement sent, not even the lock", async () => {
    const calls: string[] = [];
    const bare = bareRecording(calls);
    await expect(applyStep(S43, plainStatementSavepoints(bare), MIGRATION, c43.PRODUCTION)).rejects.toThrow(`the production runner probes the safeguards only in postgres.js's own savepoint (session.ts); this connection offers "plain-statements" — refused before the migration ran`);
    await expect(applyStep(S43, bare, MIGRATION, c43.PRODUCTION)).rejects.toThrow(/this connection offers none — refused before the migration ran/);
    await expect(R.applyIn(S43, bare, MIGRATION, c43.PRODUCTION)).rejects.toThrow(/no savepoint of its own .* no fallback/);
    expect(calls).toEqual([]);
  });
  it("with postgres.js's own, the step goes on: its first statement is the lock on employees (the stand-in then fails the role check)", async () => {
    const calls: string[] = [];
    await expect(applyStep(S43, nativeRecording(calls), MIGRATION, c43.PRODUCTION)).rejects.toThrow(/15 or later needed/);
    expect(calls[0]).toBe(`LOCK TABLE public."employees" IN EXCLUSIVE MODE`);
    expect(calls).not.toContain(MIGRATION);
  });
});

describe("the shared engine with a migration that adds no trigger to an existing table", () => {
  it("present() looks for no such trigger — `in ()` would not be SQL — while 0140's spec still looks for its own", async () => {
    const calls43: string[] = [];
    expect(await R.present(S43, bareRecording(calls43))).toEqual({ tables: [], fns: [], triggers: [] });
    expect(calls43).toHaveLength(2); // its table and its function
    expect(calls43.some((q) => /in \(\s*\)/.test(q) || /pg_trigger/.test(q))).toBe(false);
    const calls40: string[] = [];
    await R.present(c40.SPEC, bareRecording(calls40));
    expect(calls40).toHaveLength(3);
    expect(calls40[2]).toMatch(/from pg_trigger where not tgisinternal and tgname in \('incentive_calc_b_invoice_approvals_insert'\)/);
  });
});
