import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import * as R from "@/scripts/incentive-runner/addonly";
import { applyStep } from "@/scripts/incentive-runner/cli";
import { execOf } from "@/scripts/incentive-runner/session";
import * as c40 from "@/scripts/incentive-0140/core";
import * as c42 from "@/scripts/incentive-0142/core";
import { plainStatementSavepoints } from "../integration/_plain-savepoints";

// The savepoints the safeguard probes run in — scripts/incentive-runner/addonly.ts (inRolledBackSavepoint, probe,
// applyIn), session.ts (execOf) and cli.ts (applyStep) — WITHOUT a database, so they are checked on every test run: the
// real-PostgreSQL suite runs only against an approved throwaway server, and PGlite has only written-out savepoints.
// Nothing here connects to anything; cli.ts's main() is never called.

type Call = { on: string; sql: string; params?: unknown[] };
interface FakeTx {
  readonly name: string;
  /** The first failed statement sent through THIS object, caught or not — postgres.js then ends its scope with ROLLBACK. */
  failed?: Error;
  unsafe(sql: string, params?: unknown[]): Promise<unknown[]>;
  savepoint(cb: (sp: FakeTx) => Promise<unknown>): Promise<unknown>;
}
type Behaviour = { refuse?: (sql: string) => string | undefined; savepointFails?: Error; rollbackFails?: Error };

/**
 * A stand-in for a postgres.js transaction, faithful to what the runner relies on (postgres.js 3.4.9 `begin` / `scope`):
 * every statement is recorded on the object it was SENT THROUGH, and a failure is remembered there, caught or not;
 * `savepoint` hands its callback a NEW object of its own — its SAVEPOINT and ROLLBACK TO go through that object too —
 * and, when the callback throws (or a failure was remembered in it), rolls back to the savepoint and rethrows.
 */
function fakeTx(calls: Call[], b: Behaviour = {}, name = "tx"): FakeTx {
  let n = 0;
  const me: FakeTx = {
    name,
    unsafe: async (sql, params) => {
      calls.push(params?.length ? { on: name, sql, params } : { on: name, sql });
      const why = b.refuse?.(sql);
      if (why === undefined) return [];
      const err = new Error(why);
      me.failed ??= err;
      throw err;
    },
    savepoint: async (cb) => {
      if (b.savepointFails) throw b.savepointFails;
      const sp = fakeTx(calls, b, `${name}/s${n++}`);
      calls.push({ on: sp.name, sql: "savepoint" });
      try {
        const out = await cb(sp);
        if (sp.failed) throw sp.failed;
        return out;
      } catch (err) {
        calls.push({ on: sp.name, sql: "rollback to savepoint" });
        if (b.rollbackFails) throw b.rollbackFails;
        throw err;
      }
    },
  };
  return me;
}
/** session.ts's own wiring, over the stand-in. */
const native = (tx: FakeTx) => execOf(tx as unknown as postgres.TransactionSql);
/** A connection that declares no savepoint, recording what it is asked to run. */
const bareRecording = (calls: string[]): R.Exec => ({
  query: async (t) => {
    calls.push(t);
    return [];
  },
  exec: async (t) => {
    calls.push(t);
  },
});

const S40 = c40.SPEC;
const PROBE = S40.probes[0]!;
/** What 0140's safeguard says when it refuses (db/migrations/0140, line 53); its probe expects /recorded on a Forms sales invoice/. */
const REFUSED = "A Category B invoice review decision is recorded on a Forms sales invoice";
const refuseTheProbe = (sql: string) => (sql === PROBE.sql ? REFUSED : undefined);
const MIGRATION = "CREATE TABLE never_run (n int);";

describe("the safeguard probes run in the connection's own savepoint — postgres.js's in production (no database)", () => {
  it("execOf (session.ts) provides postgres.js's own savepoint and declares it — the only kind the production runner accepts", () => {
    const x = native(fakeTx([]));
    expect(typeof x.savepoint).toBe("function");
    expect(x.savepoints).toBe("postgres.js");
    expect(R.savepointKind(x)).toBe("postgres.js");
    expect(R.requireSavepoints(x)).toBe(x);
    expect(R.requireNativeSavepoints(x)).toBe(x);
  });

  it("queries inside a savepoint go through the savepoint's OWN object, never the transaction's — a nested one through its own", async () => {
    const calls: Call[] = [];
    const x = native(fakeTx(calls));
    await x.query("select 0");
    await x.savepoint(async (t) => {
      await t.query("select $1::int", [1]);
      await t.exec("select 2");
      expect(R.savepointKind(t)).toBe("postgres.js");
      await (t as R.SavepointExec).savepoint((u) => u.query("select 3"));
    });
    await x.exec("select 4");
    expect(calls).toEqual([
      { on: "tx", sql: "select 0" },
      { on: "tx/s0", sql: "savepoint" },
      { on: "tx/s0", sql: "select $1::int", params: [1] },
      { on: "tx/s0", sql: "select 2" },
      { on: "tx/s0/s0", sql: "savepoint" },
      { on: "tx/s0/s0", sql: "select 3" },
      { on: "tx", sql: "select 4" },
    ]);
  });

  it("an EXPECTED refusal is contained: rolled back to its savepoint and reported; nothing failed on the transaction itself, which stays usable — postgres.js would COMMIT it", async () => {
    const calls: Call[] = [];
    const tx = fakeTx(calls, { refuse: refuseTheProbe });
    const x = native(tx);
    const r = await R.inRolledBackSavepoint(x, (t) => t.query(PROBE.sql));
    expect(r.ok).toBe(false);
    expect((r as { ok: false; error: Error }).error.message).toBe(REFUSED);
    await expect(R.probe(S40, x)).resolves.toBeUndefined(); // 0140's real probe, refused as it must: the safeguard holds
    await x.exec("select 'still usable'");
    expect(tx.failed).toBeUndefined();
    expect(calls).toEqual([
      { on: "tx/s0", sql: "savepoint" },
      { on: "tx/s0", sql: PROBE.sql },
      { on: "tx/s0", sql: "rollback to savepoint" },
      { on: "tx/s1", sql: "savepoint" },
      { on: "tx/s1", sql: PROBE.sql },
      { on: "tx/s1", sql: "rollback to savepoint" },
      { on: "tx", sql: "select 'still usable'" },
    ]);
  });

  it("an ACCEPTED probe is rolled back too — nothing is left behind — and fails the safeguard", async () => {
    const calls: Call[] = [];
    const tx = fakeTx(calls); // the database accepts everything
    const x = native(tx);
    expect(await R.inRolledBackSavepoint(x, (t) => t.exec("insert into t values (1)"))).toEqual({ ok: true });
    await expect(R.probe(S40, x)).rejects.toThrow(`0140 safeguard "${PROBE.name}" did NOT refuse what it must`);
    expect(calls).toEqual([
      { on: "tx/s0", sql: "savepoint" },
      { on: "tx/s0", sql: "insert into t values (1)" },
      { on: "tx/s0", sql: "rollback to savepoint" },
      { on: "tx/s1", sql: "savepoint" },
      { on: "tx/s1", sql: PROBE.sql },
      { on: "tx/s1", sql: "rollback to savepoint" },
    ]);
    expect(tx.failed).toBeUndefined();
  });

  it("a refusal for ANOTHER reason fails the safeguard (rolled back too); with several probes, the first that misbehaves stops it", async () => {
    const calls: Call[] = [];
    await expect(R.probe(S40, native(fakeTx(calls, { refuse: () => 'duplicate key value violates unique constraint "x"' })))).rejects.toThrow(`0140 safeguard "${PROBE.name}" refused for another reason: duplicate key value violates unique constraint "x"`);
    expect(calls.at(-1)).toEqual({ on: "tx/s0", sql: "rollback to savepoint" });
    const S42 = c42.SPEC;
    const two: Call[] = [];
    await expect(R.probe(S42, native(fakeTx(two, { refuse: () => "something else" })))).rejects.toThrow(`0142 safeguard "${S42.probes[0]!.name}" refused for another reason: something else`);
    expect(two.filter((c) => c.sql === "savepoint")).toHaveLength(1);
  });

  it("a savepoint that FAILS — or doesn't throw — fails CLOSED: the safeguard fails, it never passes", async () => {
    // The savepoint can't be taken (say the connection is gone).
    await expect(R.probe(S40, native(fakeTx([], { savepointFails: new Error("write CONNECTION_CLOSED") })))).rejects.toThrow(/refused for another reason: write CONNECTION_CLOSED/);
    // The safeguard refused as it must, but rolling back to the savepoint failed: that error comes back, not the refusal.
    await expect(R.probe(S40, native(fakeTx([], { refuse: refuseTheProbe, rollbackFails: new Error("ROLLBACK TO SAVEPOINT failed") })))).rejects.toThrow(/refused for another reason: ROLLBACK TO SAVEPOINT failed/);
    // A savepoint that swallows the error and returns (postgres.js's never does) counts as ACCEPTED — even of a refusal.
    const swallowing: R.SavepointExec = {
      query: async () => [],
      exec: async () => {},
      savepoints: "postgres.js",
      savepoint: async <T>(fn: (t: R.Exec) => Promise<T>) => {
        try {
          return await fn(swallowing);
        } catch {
          return undefined as T;
        }
      },
    };
    expect(
      await R.inRolledBackSavepoint(swallowing, async () => {
        throw new Error(REFUSED);
      }),
    ).toEqual({ ok: true });
    await expect(R.probe(S40, swallowing)).rejects.toThrow(/did NOT refuse what it must/);
  });

  it("WITHOUT a declared savepoint nothing runs: applyIn and the probes refuse before the first statement — there is no fallback", async () => {
    const calls: string[] = [];
    const bare = bareRecording(calls);
    await expect(R.applyIn(S40, bare, MIGRATION, c40.PRODUCTION)).rejects.toThrow("the connection has no savepoint of its own to probe the safeguards in (postgres.js's tx.savepoint, session.ts) — refused: there is no fallback to written-out SAVEPOINT statements");
    await expect(R.probe(S40, bare)).rejects.toThrow(/no savepoint of its own/);
    await expect(
      R.inRolledBackSavepoint(bare, async () => {
        calls.push("fn");
      }),
    ).rejects.toThrow(/no savepoint of its own/);
    expect(calls).toEqual([]); // no lock, no query, no migration, no probe
    // Half a declaration is none.
    const savepoint = async <T>(fn: (t: R.Exec) => Promise<T>) => fn(bare);
    expect(R.savepointKind({ ...bare, savepoints: "postgres.js" } as R.Exec)).toBeNull();
    expect(R.savepointKind({ ...bare, savepoint } as R.Exec)).toBeNull();
    expect(R.savepointKind({ ...bare, savepoints: "hand-written", savepoint } as R.Exec)).toBeNull();
  });

  it("the PRODUCTION apply step (cli.ts) accepts ONLY postgres.js's own savepoint: written-out statements (PGlite's kind) or none are refused before the migration runs", async () => {
    const calls: string[] = [];
    const bare = bareRecording(calls);
    const written = plainStatementSavepoints(bare);
    expect(R.savepointKind(written)).toBe("plain-statements");
    expect(() => R.requireNativeSavepoints(written)).toThrow(`the production runner probes the safeguards only in postgres.js's own savepoint (session.ts); this connection offers "plain-statements" — refused before the migration ran`);
    expect(() => R.requireNativeSavepoints(bare)).toThrow(/this connection offers none — refused before the migration ran/);
    await expect(applyStep(S40, written, MIGRATION, c40.PRODUCTION)).rejects.toThrow(/offers "plain-statements"/);
    await expect(applyStep(S40, bare, MIGRATION, c40.PRODUCTION)).rejects.toThrow(/offers none/);
    expect(calls).toEqual([]); // not one statement — not even the lock
    // With postgres.js's own it goes on into applyIn, whose first statement is the lock (the stand-in then fails the role check).
    const ran: Call[] = [];
    await expect(applyStep(S40, native(fakeTx(ran)), MIGRATION, c40.PRODUCTION)).rejects.toThrow(/15 or later needed/);
    expect(ran[0]).toEqual({ on: "tx", sql: `LOCK TABLE ${S40.lockTables.map((t) => `public."${t}"`).join(", ")} IN EXCLUSIVE MODE` });
    expect(ran.some((c) => c.sql === MIGRATION)).toBe(false);
  });

  it("PGlite's written-out savepoints (tests only) contain a refusal on PGlite; over postgres.js they leave it on the transaction itself — the 2026-11-24 failure, and why production refuses them", async () => {
    const calls: string[] = [];
    const pglite: R.Exec = {
      query: async (t) => {
        calls.push(t);
        if (t === PROBE.sql) throw new Error(REFUSED);
        return [];
      },
      exec: async (t) => {
        calls.push(t);
      },
    };
    await expect(R.probe(S40, plainStatementSavepoints(pglite))).resolves.toBeUndefined();
    expect(calls).toEqual(["SAVEPOINT runner_probe_0", PROBE.sql, "ROLLBACK TO SAVEPOINT runner_probe_0"]);
    // The same probe written out over a postgres.js transaction: the refusal is sent through the transaction itself.
    const tx = fakeTx([], { refuse: refuseTheProbe });
    await R.probe(S40, plainStatementSavepoints(native(tx)));
    expect(tx.failed?.message).toBe(REFUSED); // postgres.js now ends the whole transaction with ROLLBACK, never COMMIT
  });
});
