import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import * as R from "@/scripts/incentive-runner/addonly";
import { applyStep } from "@/scripts/incentive-runner/cli";
import { approvalProblem, readFlow, type Log } from "@/scripts/incentive-runner/flow";
import { execOf, sessionOver } from "@/scripts/incentive-runner/session";
import * as c40 from "@/scripts/incentive-0140/core";
import * as c41 from "@/scripts/incentive-0141/core";
import * as c42 from "@/scripts/incentive-0142/core";
import * as c43 from "@/scripts/salary-0143/core";
import * as c44 from "@/scripts/collection-0144/core";
import { plainStatementSavepoints } from "../integration/_plain-savepoints";

// Migration 0144's pinned runner (scripts/collection-0144) WITHOUT a database, so it is checked on every test run: the
// approvals, the production target and port, postgres.js's own savepoint required before anything runs, the preflight's
// READ ONLY transaction, and the shared engine with a constraint-change spec. Nothing here connects to anything;
// cli.ts's main() is never called. (Its logic on a database: tests/integration/collection-0144-runner.db.test.ts.)

const S44 = c44.SPEC;
const P = S44.pins;
const MIGRATION = "ALTER TABLE never_run ADD COLUMN n int;";
const target = { id: "0144", fingerprint: R.PRODUCTION_FINGERPRINT, pins: P };
const ROOT = resolve(__dirname, "../..");
// Line endings are normalised: a Windows checkout has CRLF, the expected text has LF.
const src = (p: string) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");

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
const fakeTx = (calls: string[]) => {
  const tx = {
    unsafe: async (sql: string) => {
      calls.push(sql);
      return [];
    },
    savepoint: async (cb: (sp: unknown) => Promise<unknown>) => cb(tx),
  };
  return tx;
};
const nativeRecording = (calls: string[]) => execOf(fakeTx(calls) as unknown as postgres.TransactionSql);

describe("0144's approvals: the production fingerprint, and the hash typed twice", () => {
  it("every mode needs --expect-fingerprint to be production's; preflight and verify need nothing more", () => {
    for (const mode of ["preflight", "verify", "apply", "rollback"] as const) {
      expect(approvalProblem({}, {}, { ...target, mode })).toBe(`--expect-fingerprint must be ${R.PRODUCTION_FINGERPRINT}`);
      expect(approvalProblem({ "expect-fingerprint": "0000000000" }, {}, { ...target, mode })).toBe(`--expect-fingerprint must be ${R.PRODUCTION_FINGERPRINT}`);
    }
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT }, {}, { ...target, mode: "preflight" })).toBeNull();
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT }, {}, { ...target, mode: "verify" })).toBeNull();
  });
  it("apply: --commit, and the pinned migration sha256 in BOTH --expect-sha256-0144 and APPROVE_0144 — never one alone, never another hash", () => {
    const fp = { "expect-fingerprint": R.PRODUCTION_FINGERPRINT };
    const refusal = "--expect-sha256-0144 and APPROVE_0144 must both equal the pinned migration sha256";
    expect(approvalProblem(fp, {}, { ...target, mode: "apply" })).toMatch(/this runner only commits/);
    expect(approvalProblem({ ...fp, commit: true }, {}, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0144": P.migration }, {}, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true }, { APPROVE_0144: P.migration }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0144": P.rollback }, { APPROVE_0144: P.rollback }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0144": P.migration }, { APPROVE_0143: P.migration }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0144": c43.SPEC.pins.migration }, { APPROVE_0144: c43.SPEC.pins.migration }, { ...target, mode: "apply" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-0144": P.migration }, { APPROVE_0144: P.migration }, { ...target, mode: "apply" })).toBeNull();
  });
  it("rollback: --check (read only), or --commit with the pinned ROLLBACK sha256 in both --expect-sha256-rollback and APPROVE_0144_ROLLBACK", () => {
    const fp = { "expect-fingerprint": R.PRODUCTION_FINGERPRINT };
    const refusal = "--expect-sha256-rollback and APPROVE_0144_ROLLBACK must both equal the pinned rollback sha256";
    expect(approvalProblem(fp, {}, { ...target, mode: "rollback" })).toBe("choose --check (read only) or --commit");
    expect(approvalProblem({ ...fp, check: true }, {}, { ...target, mode: "rollback" })).toBeNull();
    expect(approvalProblem({ ...fp, commit: true }, {}, { ...target, mode: "rollback" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-rollback": P.migration }, { APPROVE_0144_ROLLBACK: P.migration }, { ...target, mode: "rollback" })).toBe(refusal);
    expect(approvalProblem({ ...fp, commit: true, "expect-sha256-rollback": P.rollback }, { APPROVE_0144_ROLLBACK: P.rollback }, { ...target, mode: "rollback" })).toBeNull();
  });
});

describe("0144's target: production's exact fingerprint on a Supabase host, on port 6543, or nothing", () => {
  it("any other database is refused before a connection is opened — and the URL is never repeated", () => {
    for (const url of ["postgres://runner:not-a-secret@127.0.0.1:55441/postgres", "postgres://someone:not-a-secret@db.example.supabase.co:5432/postgres", "postgres://someone:not-a-secret@db.example.supabase.co:6543/other"]) {
      let message = "";
      try {
        R.assertTarget(url, c44.PRODUCTION);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(new RegExp(`^target fingerprint [0-9a-f]{10} is not production \\(${R.PRODUCTION_FINGERPRINT}\\)$`));
      expect(message).not.toContain("not-a-secret");
    }
    expect(() => R.assertTarget("not a url", c44.PRODUCTION)).toThrow("the connection URL can't be read (not shown)");
  });
  it("the port is pinned to 6543 (the transaction pooler production was applied through); 0140–0143 pin none, as before", () => {
    expect(R.portProblem("6543", c44.PRODUCTION)).toBeNull();
    expect(R.portProblem("5432", c44.PRODUCTION)).toBe("target port 5432 is not the pinned 6543");
    expect(R.portProblem("", c44.PRODUCTION)).toBe("target port (none) is not the pinned 6543");
    for (const p of [c40.PRODUCTION, c41.PRODUCTION, c42.PRODUCTION, c43.PRODUCTION]) {
      expect(R.portProblem("5432", p)).toBeNull();
      expect([p.port, p.serverVersionNum, p.ledger.names]).toEqual([undefined, undefined, undefined]);
    }
    for (const s of [c40.SPEC, c41.SPEC, c42.SPEC, c43.SPEC]) expect(s.alters).toBeUndefined();
  });
  it("the command line checks the target — fingerprint, host and pinned port — before it creates the client", () => {
    const cli = src("scripts/incentive-runner/cli.ts").replace(/\r\n/g, "\n");
    const connect = cli.slice(cli.indexOf("function connect("), cli.indexOf("const log: Log"));
    expect(connect.indexOf("assertTarget(url, production)")).toBeGreaterThan(0);
    expect(connect.indexOf("assertTarget(url, production)")).toBeLessThan(connect.indexOf("postgres(url"));
    expect(connect).toMatch(/process\.env\.INCENTIVE_PRODUCTION_DATABASE_URL/);
    // The code (comments aside) reads no env file; it reads exactly two files — the pinned migration and rollback.
    const code = cli.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/(?<!process)\.env\b|dotenv/); // process.env carries only the URL and the APPROVE_ tokens
    expect(code.match(/readFileSync\(/g)).toHaveLength(2);
    expect(code).toContain(`readFileSync(resolve(REPO, "db/migrations", s.files.migration))`);
    expect(code).toContain(`readFileSync(resolve(REPO, "db/rollback", s.files.rollback))`);
  });
});

describe("0144's preflight is READ ONLY: it cannot write", () => {
  it("cli.ts runs preflight, verify and rollback --check only through readFlow, and only apply / rollback --commit through writeFlow", () => {
    const cli = src("scripts/incentive-runner/cli.ts").replace(/\r\n/g, "\n");
    expect(cli).toMatch(/if \(mode === "preflight"\) r = await readFlow\(c\.session, "PREFLIGHT"/);
    expect(cli).toMatch(/else if \(mode === "verify"\) r = await readFlow\(c\.session, "VERIFICATION"/);
    expect(cli).toMatch(/else if \(mode === "apply"\) r = await writeFlow\(/);
    expect(cli).toMatch(/else if \(args\(\)\.check === true\) r = await readFlow\(c\.session, "ROLLBACK CHECK"/);
    expect(cli.match(/writeFlow\(c\.session/g)).toHaveLength(2);
  });
  it("readFlow opens ONE transaction of kind 'read', which session.ts begins as READ ONLY (180 s at most)", async () => {
    const begins: string[] = [];
    const sent: string[] = [];
    const sql = {
      begin: async (mode: string, cb: (tx: unknown) => Promise<unknown>) => {
        begins.push(mode);
        return cb(fakeTx(sent));
      },
      end: async () => {},
    };
    const lines: string[] = [];
    const log: Log = { out: (l) => lines.push(l), err: (l) => lines.push(`ERR ${l}`) };
    const r = await readFlow(sessionOver(sql as unknown as postgres.Sql), "PREFLIGHT", async (x) => {
      await x.query("select 1");
      return "PREFLIGHT OK";
    }, log);
    expect(r).toEqual({ outcome: "ok", exitCode: 0 });
    expect(begins).toEqual(["read only"]);
    expect(sent[0]).toBe("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '120s'; SET LOCAL transaction_timeout = '180s'");
    expect(lines).toEqual(["PREFLIGHT OK"]);
  });
  it("its CLI files only call the shared command line with their own mode — none reads a file or the environment itself", () => {
    for (const mode of ["preflight", "apply", "verify", "rollback"]) {
      const f = src(`scripts/collection-0144/${mode}.ts`);
      const code = f.split("\n").filter((l) => !l.startsWith("//")).join("\n").trim();
      expect(code).toBe(`import { PRODUCTION, SPEC } from "./core";\nimport { main } from "../incentive-runner/cli";\n\nmain(SPEC, PRODUCTION, "${mode}");`);
    }
    const core = src("scripts/collection-0144/core.ts");
    expect(core).not.toMatch(/readFileSync|process\.env|\.env|postgres\(/);
    expect(core).toMatch(/^import type \{ Expect, Spec \} from "\.\.\/incentive-runner\/addonly";$/m);
  });
});

describe("0144's production apply step: postgres.js's own savepoint, checked before anything runs", () => {
  it("written-out savepoints (PGlite's kind) and a connection with none are refused — not one statement sent, not even the lock", async () => {
    const calls: string[] = [];
    const bare = bareRecording(calls);
    await expect(applyStep(S44, plainStatementSavepoints(bare), MIGRATION, c44.PRODUCTION)).rejects.toThrow(`the production runner probes the safeguards only in postgres.js's own savepoint (session.ts); this connection offers "plain-statements" — refused before the migration ran`);
    await expect(applyStep(S44, bare, MIGRATION, c44.PRODUCTION)).rejects.toThrow(/this connection offers none — refused before the migration ran/);
    await expect(R.applyIn(S44, bare, MIGRATION, c44.PRODUCTION)).rejects.toThrow(/no savepoint of its own .* no fallback/);
    expect(calls).toEqual([]);
  });
  it("with postgres.js's own, the step goes on: its FIRST statement is the ACCESS EXCLUSIVE lock on collection_closures — nothing is upgraded later (the stand-in then fails the role check)", async () => {
    const calls: string[] = [];
    await expect(applyStep(S44, nativeRecording(calls), MIGRATION, c44.PRODUCTION)).rejects.toThrow(/15 or later needed/);
    expect(calls[0]).toBe(`LOCK TABLE public."collection_closures" IN ACCESS EXCLUSIVE MODE`);
    expect(calls).not.toContain(MIGRATION);
    // 0140–0143 keep EXCLUSIVE (reads continue), exactly as before.
    for (const s of [c40.SPEC, c41.SPEC, c42.SPEC, c43.SPEC]) expect(s.lockMode).toBeUndefined();
    const c43calls: string[] = [];
    await expect(applyStep(c43.SPEC, nativeRecording(c43calls), MIGRATION, c43.PRODUCTION)).rejects.toThrow(/15 or later needed/);
    expect(c43calls[0]).toBe(`LOCK TABLE public."employees" IN EXCLUSIVE MODE`);
  });
});

describe("the shared engine with a constraint-change spec", () => {
  it("present() looks for no new table, function or trigger — `in ()` would not be SQL — only at collection_closures's whole definition", async () => {
    const calls: string[] = [];
    const p = await R.present(S44, bareRecording(calls));
    expect(p).toEqual({ tables: [], fns: [], triggers: [], altered: "other" }); // the stand-in returns nothing: neither state
    expect(calls).toHaveLength(5); // its columns, constraints, indexes, triggers, security
    expect(calls.some((q) => /in \(\s*\)/.test(q))).toBe(false);
    expect(calls[0]).toMatch(/format_type\(a\.atttypid, a\.atttypmod\) type, a\.attnotnull nn, .* where a\.attrelid = to_regclass\('public\.collection_closures'\) and a\.attnum > 0 and not a\.attisdropped order by a\.attnum$/);
    expect(calls[1]).toMatch(/from pg_constraint where conrelid = to_regclass\('public\.collection_closures'\)$/);
    expect(calls[2]).toMatch(/from pg_indexes where schemaname = 'public' and tablename = 'collection_closures'$/);
    expect(calls[3]).toMatch(/from pg_trigger where tgrelid = to_regclass\('public\.collection_closures'\) and not tgisinternal$/);
    expect(calls[4]).toMatch(/from pg_class c where c\.oid = to_regclass\('public\.collection_closures'\)$/);
  });
  it("the ledger-set pin is order-free over the same names and refuses one name swapped", () => {
    const files = ["0001_a.sql", "0000_b.sql", "0002_c.sql"];
    expect(R.ledgerNames(files)).toBe(R.ledgerNames([...files].reverse()));
    expect(R.ledgerNames(files)).not.toBe(R.ledgerNames(["0001_a.sql", "0000_b.sql", "0002_x.sql"]));
  });
  it("the probes and the existing-row check name only collection_closures: five refusals by CHECK name, two writes the new rules must accept", () => {
    expect(S44.probes).toHaveLength(7);
    for (const p of S44.probes) expect(p.sql).toMatch(/^insert into public\.collection_closures \(/);
    const refusals = S44.probes.filter((p) => !p.accept);
    expect(refusals).toHaveLength(5);
    for (const p of refusals) expect(p.refusal?.source).toMatch(/^violates check constraint "collection_closures_(close_reason|zero|reopen_reason)_check"$/);
    const accepts = S44.probes.filter((p) => p.accept);
    expect(accepts.map((p) => p.refusal)).toEqual([undefined, undefined]);
    expect(accepts[0]!.sql).toContain(`'collection_done', 'runner-probe', null, now(), 'outstanding_positive')`);
    expect(accepts[1]!.sql).toContain(`'outstanding_zero', 'runner-probe', 0, now(), 'listed_in_upload')`);
    // A real company or nothing: with none, company_id is NULL and the write is refused — the apply aborts (fails closed).
    for (const p of accepts) expect(p.sql).toContain("(select id from public.collection_master_companies order by id limit 1)");
    expect(S44.alters!.usage.sql).toMatch(/^select count\(\*\)::int n from public\.collection_closures where close_reason = 'collection_done' or reopen_reason = 'listed_in_upload'$/);
    expect(S44.alters!.violations.sql).toMatch(/from public\.collection_closures$/);
  });
});
