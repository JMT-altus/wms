import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { plainStatementSavepoints } from "./_plain-savepoints";
import { closeGuarded, createTempDatabase, ensureRestRoles, openGuarded, realPgTarget, urlFor, type Guarded } from "./_real-pg";

// Migration 0143 (salary slip templates) through its pinned runner on REAL PostgreSQL 17+: the shared add-only engine
// (scripts/incentive-runner/addonly.ts), the runners' flow and exact transaction setup (session.ts), and the production
// apply body itself (cli.ts applyStep: postgres.js's own savepoint required, then applyIn) — over a client with
// production's options (cli.ts: max 1, prepare false, idle_timeout 5). cli.ts's main() and connect() — the only code
// that reaches production — are never called, and nothing here reads .env.local.
//
// On a database built to production's state after 0142 (employees and salary runs with existing data, the ledger of
// every repository file up to 0142 — 155 rows, as production's — RLS on every table, the REST roles with Supabase's
// default grants) it proves what PGlite can't: the PGlite-taken listing pin matches real PostgreSQL; every safeguard is
// refused inside postgres.js's own savepoint and the transaction still commits; written-out savepoints and a connection
// without one are refused before anything runs; an unexpected error rolls everything back; a busy employees table makes
// the runner give up at its 5 s lock timeout, its lock the only statement sent; never twice; deleting a version's author
// clears only created_by_id; rollback refused once a version is saved, and before use back to EXACTLY the state after 0142.
//
// It runs ONLY through tests/integration/_real-pg.ts: TEST_PG_URL unset → SKIPPED (never passed, never on PGlite); set
// but unsafe → the run FAILS; the server must be PostgreSQL 17+ with no wms_demo% database; it creates ONE database of
// its own (wms_runner_0143_<random>) and drops only that. It needs the anon / authenticated roles (or
// TEST_PG_ALLOW_ROLES=create-missing). RUN on 2026-11-25 on an approved temporary PostgreSQL 17.6 cluster (127.0.0.1, its
// own data folder, removed afterwards): 10 of 10 passed, twice — the PGlite-taken listing pin matched — and the 0138–0142
// chain suite passed 21 of 21 in the same session.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 300_000 });
const target = realPgTarget();

import postgres from "postgres";
import { isPgEnum } from "drizzle-orm/pg-core";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "@/db/schema";
import * as R from "@/scripts/incentive-runner/addonly";
import { applyStep } from "@/scripts/incentive-runner/cli";
import { readFlow, writeFlow, type Log } from "@/scripts/incentive-runner/flow";
import { execOf, sessionOver } from "@/scripts/incentive-runner/session";
import * as c43 from "@/scripts/salary-0143/core";

const S43 = c43.SPEC;
const RAW = (dir: string, f: string) => readFileSync(resolve(__dirname, `../../db/${dir}/${f}`));
const text = () => ({ migration: R.pinned(S43.files.migration, RAW("migrations", S43.files.migration), S43.pins.migration), rollback: R.pinned(S43.files.rollback, RAW("rollback", S43.files.rollback), S43.pins.rollback) });
const FILES = readdirSync(resolve(__dirname, "../../db/migrations")).filter((f) => f.endsWith(".sql")).sort();

let guard: Guarded | undefined;
let DB_NAME = "";
/** The fixture's and the reads' connection. */
let pool: postgres.Sql | undefined;
/** The runner's connection, with production's client options (cli.ts connect()). */
let prodLike: postgres.Sql | undefined;
let base = 0;
let original = "";
let originalData: Record<string, string> = {};
let originalRuns: unknown[] = [];
let asha = "";
const SENTINEL = "__undo__";
/** A transaction that is always rolled back. */
const scratch = (fn: (x: R.Exec) => Promise<void>) =>
  pool!
    .begin(async (tx) => {
      await fn(execOf(tx));
      throw new Error(SENTINEL);
    })
    .catch((e: Error) => {
      if (e.message !== SENTINEL) throw e;
    });
const x0 = (): R.Exec => ({ query: async <T>(t: string, p: unknown[] = []) => (await pool!.unsafe(t, p as never[])) as unknown as T[], exec: async (t: string) => void (await pool!.unsafe(t)) });
/** The runners' own transaction setup, over the production-like client (never closed by a flow). */
const real = () => sessionOver(prodLike!, { end: false });
/** A transaction's connection object WITHOUT its savepoint, recording every statement sent through it. */
const recording = (x: R.Exec, seen: string[]): R.Exec => ({
  query: <T = Record<string, unknown>>(t: string, p?: unknown[]) => {
    seen.push(t);
    return x.query<T>(t, p);
  },
  exec: (t: string) => {
    seen.push(t);
    return x.exec(t);
  },
});
const E43 = (): R.Expect => ({ ledger: c43.PRODUCTION.ledger, tables: { before: base, after: base + 1 }, role: false });
const quiet = (): Log & { lines: string[] } => {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(`ERR ${l}`) };
};
const runs = async () => [...(await pool!`select employee_id, month, gross::text, net_payable::text, created_at from salary_runs order by month, employee_id`)];

describe.skipIf(!target)("0143 through its pinned runner on real PostgreSQL 17+", () => {
  beforeAll(async () => {
    guard = await openGuarded(target!);
    console.info(`real PostgreSQL target: ${guard.describe}`);
    await ensureRestRoles(guard);
    DB_NAME = await createTempDatabase(guard, "wms_runner_0143");
    pool = postgres(urlFor(target!, DB_NAME), { max: 4, onnotice: () => {} });
    prodLike = postgres(urlFor(target!, DB_NAME), { max: 1, prepare: false, idle_timeout: 5, onnotice: () => {} });
    const enums = Object.fromEntries(Object.entries(schema).filter(([, v]) => isPgEnum(v)));
    const tables = { employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, fieldPermissionGrants: schema.fieldPermissionGrants, moduleAccessGrants: schema.moduleAccessGrants, salaryRuns: schema.salaryRuns };
    await pool.unsafe("create extension if not exists pg_trgm");
    for (const s of await generateMigration(generateDrizzleJson({}), generateDrizzleJson({ ...enums, ...tables }))) {
      try {
        await pool.unsafe(s);
      } catch (e) {
        if (!(/FOREIGN KEY/i.test(s) && /does not exist/i.test((e as Error).message))) throw e;
      }
    }
    // Supabase's default: new tables are granted to the REST roles — 0143 must revoke them itself (this database only).
    await pool.unsafe(`alter default privileges in schema public grant all on tables to anon, authenticated`);
    // The ledger as production's after 0142: every repository file up to 0142 (155), applied in order.
    await pool.unsafe(`create table public.__schema_applied (filename text primary key, applied_at timestamptz not null default now())`);
    for (const [i, f] of FILES.filter((f) => f <= S43.predecessor).entries()) await pool.unsafe(`insert into public.__schema_applied (filename, applied_at) values ($1, timestamptz '2026-01-01 00:00:00+00' + make_interval(secs => $2))`, [f, i]);
    await pool.unsafe(`do $$ declare r record; begin for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop execute format('alter table public.%I enable row level security', r.relname); end loop; end $$;`);
    // Existing data every step must leave exactly as it is: people and their salary runs (the slips' figures).
    asha = (await pool`insert into employees (name, email, role) values ('Asha', 'asha@example.test', 'both') returning id`)[0]!.id as string;
    const ravi = (await pool`insert into employees (name, email, role) values ('Ravi', 'ravi@example.test', 'both') returning id`)[0]!.id as string;
    for (const [emp, month, net] of [[asha, "2026-09", "41000.00"], [asha, "2026-10", "42000.00"], [ravi, "2026-10", "38000.00"]] as const) {
      await pool`insert into salary_runs (employee_id, fy, month, annual_ctc, days_in_month, payable_days, late_deduction_days, gross, pending_balance_in, net_payable) values (${emp}, '2026-27', ${month}, 600000, 30, 30, 0, 50000, 0, ${net})`;
    }
    base = (await R.tableCount(x0())).n;
    original = await R.catalogue(S43, x0());
    originalData = await R.dataFingerprints(S43, x0());
    originalRuns = await runs();
  });
  afterAll(async () => {
    await closeGuarded(guard, [pool, prodLike]);
  });

  it("the target: a guarded PostgreSQL 17+ throwaway server, this run's own database, the REST roles present; the pins hold", async () => {
    expect(guard!.versionNum).toBeGreaterThanOrEqual(R.MIN_SERVER_VERSION_NUM);
    expect(await R.serverProblem(x0())).toBeNull();
    expect((await pool!`select count(*)::int n from pg_roles where rolname in ('anon', 'authenticated')`)[0]!.n).toBe(2);
    expect((await pool!`select current_database() d`)[0]!.d).toBe(DB_NAME);
    expect([R.sha256(R.canonicalBytes(RAW("migrations", S43.files.migration))), R.sha256(R.canonicalBytes(RAW("rollback", S43.files.rollback)))]).toEqual([S43.pins.migration, S43.pins.rollback]);
  });

  it("at the state after 0142 (155 rows, 0142 last): the read-only preflight passes", async () => {
    const pre = quiet();
    expect(await readFlow(real(), "PREFLIGHT", async (x) => `ok ${(await R.preApply(S43, x, E43())).ledger.length}`, pre)).toEqual({ outcome: "ok", exitCode: 0 });
    expect(pre.lines).toEqual(["ok 155"]);
  });

  it("before anything runs, the PRODUCTION apply step refuses written-out savepoints (PGlite's kind) and a connection with none — nothing sent, nothing committed", async () => {
    const ledgerBefore = await R.ledger(x0());
    const cases: [string, (x: R.Exec, seen: string[]) => Promise<string>, RegExp][] = [
      ["written-out savepoints", (x, seen) => applyStep(S43, plainStatementSavepoints(recording(x, seen)), text().migration, E43()), /ABORTED \(nothing committed\): the production runner probes the safeguards only in postgres\.js's own savepoint \(session\.ts\); this connection offers "plain-statements" — refused before the migration ran/],
      ["no savepoint", (x, seen) => applyStep(S43, recording(x, seen), text().migration, E43()), /ABORTED \(nothing committed\): the production runner .* this connection offers none — refused before the migration ran/],
    ];
    for (const [label, body, why] of cases) {
      const seen: string[] = [];
      const log = quiet();
      expect([label, await writeFlow(real(), { id: "0143", action: "apply" }, (x) => body(x, seen), (x) => R.verifyApplied(S43, x, E43()), log)]).toEqual([label, { outcome: "aborted", exitCode: 1 }]);
      expect(log.lines.join(" | ")).toMatch(why);
      expect([label, seen]).toEqual([label, []]);
      expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
      expect(await R.ledger(x0())).toEqual(ledgerBefore);
    }
  });

  it("an UNEXPECTED SQL error during the apply rolls everything back: no table, function or ledger row — reported as ABORTED, never committed", async () => {
    const ledgerBefore = await R.ledger(x0());
    // A real PostgreSQL error raised just as the ledger row would be written (after the migration's own SQL ran).
    const failing = (x: R.Exec): R.Exec => ({
      ...x,
      query: async <T>(t: string, p?: unknown[]) => {
        if (/insert into public\.__schema_applied/i.test(t)) await x.query(`select 1/0`);
        return x.query<T>(t, p);
      },
    });
    const log = quiet();
    expect(await writeFlow(real(), { id: "0143", action: "apply" }, (x) => applyStep(S43, failing(x), text().migration, E43()), (x) => R.verifyApplied(S43, x, E43()), log)).toEqual({ outcome: "aborted", exitCode: 1 });
    expect(log.lines.join(" | ")).toMatch(/ABORTED \(nothing committed\): division by zero/);
    expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect(await R.ledger(x0())).toEqual(ledgerBefore);
    expect(await R.catalogue(S43, x0())).toBe(original);
  });

  it("while another transaction is writing to employees, the PRODUCTION apply step's first and only statement is its lock: it waits at most the 5 s lock timeout and is refused — nothing committed", async () => {
    const ledgerBefore = await R.ledger(x0());
    const blocker = await pool!.reserve();
    const seen: string[] = [];
    try {
      await blocker`begin`;
      await blocker`lock table public.employees in row exclusive mode`; // what any writer to employees holds
      // The runner's own connection object, every statement recorded — its postgres.js savepoint kept.
      const watched = (x: R.Exec): R.Exec => ({
        ...x,
        query: <T = Record<string, unknown>>(t: string, p?: unknown[]) => {
          seen.push(t);
          return x.query<T>(t, p);
        },
        exec: (t: string) => {
          seen.push(t);
          return x.exec(t);
        },
      });
      const log = quiet();
      const t0 = Date.now();
      const r = await writeFlow(real(), { id: "0143", action: "apply" }, (x) => applyStep(S43, watched(x), text().migration, E43()), (x) => R.verifyApplied(S43, x, E43()), log);
      const waited = Date.now() - t0;
      console.info(`the runner waited ${waited} ms for employees, then was refused`);
      expect(r).toEqual({ outcome: "aborted", exitCode: 1 });
      expect(log.lines.join(" | ")).toMatch(/ABORTED \(nothing committed\): canceling statement due to lock timeout/);
      expect(seen).toEqual([`LOCK TABLE public."employees" IN EXCLUSIVE MODE`]);
      expect(waited).toBeGreaterThanOrEqual(4_500);
      expect(waited).toBeLessThan(15_000);
    } finally {
      await blocker`rollback`.catch(() => undefined);
      blocker.release();
    }
    expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect(await R.ledger(x0())).toEqual(ledgerBefore);
    expect(await R.catalogue(S43, x0())).toBe(original);
  });

  it("0143 through the PRODUCTION apply step: every safeguard refused inside postgres.js's own savepoint, COMMITTED, verified; the PGlite-taken listing matches real PostgreSQL; RLS on, no REST access; everything else unchanged", async () => {
    const log = quiet();
    const r = await writeFlow(real(), { id: "0143", action: "apply" }, (x) => applyStep(S43, x, text().migration, E43()), (x) => R.verifyApplied(S43, x, E43()), log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(log.lines.join(" | ")).toMatch(/in-transaction checks OK: .* every safeguard refused its probe .* ledger 156 \| COMMITTED/);
    expect(R.sha256(await R.listing(S43, x0()))).toBe(S43.canon);
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([156, S43.files.migration, S43.files.migration]);
    expect((await R.tableCount(x0())).n).toBe(base + 1);
    const [s] = await pool!<{ rls: boolean; anon: boolean; auth: boolean }[]>`select c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') anon, has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') auth from pg_class c where c.relname = 'salary_slip_templates' and c.relnamespace = 'public'::regnamespace`;
    expect(s).toEqual({ rls: true, anon: false, auth: false });
    expect(await R.catalogue(S43, x0())).toBe(original);
    expect(await R.dataFingerprints(S43, x0())).toEqual(originalData);
    expect(await runs()).toEqual(originalRuns);
    expect(await R.data(S43, x0())).toBeNull(); // the probes left nothing behind
  });

  it("never twice: the preflight refuses, and so does the production apply step — nothing committed", async () => {
    await expect(R.preApply(S43, x0(), E43())).rejects.toThrow(/0143 \(or a later file\) is already recorded/);
    const log = quiet();
    expect(await writeFlow(real(), { id: "0143", action: "apply" }, (x) => applyStep(S43, x, text().migration, E43()), (x) => R.verifyApplied(S43, x, E43()), log)).toEqual({ outcome: "aborted", exitCode: 1 });
    expect(log.lines.join(" | ")).toMatch(/ABORTED \(nothing committed\): 0143 \(or a later file\) is already recorded/);
    expect((await R.ledger(x0())).files.filter((f) => f === S43.files.migration)).toHaveLength(1);
  });

  it("saved versions are history: no edit, no delete; rollback refused once one exists — by the runner and by the rollback SQL itself", async () => {
    await scratch(async (x) => {
      await x.query(`insert into salary_slip_templates (version_no, settings, created_by_id, created_by_name) values (1, '{"title":"v1"}', $1, 'Asha')`, [asha]);
      expect(await R.inRolledBackSavepoint(x, (t) => t.query(`update salary_slip_templates set settings = '{}'`))).toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/kept as they were saved/) }) });
      expect(await R.inRolledBackSavepoint(x, (t) => t.query(`delete from salary_slip_templates`))).toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/kept as they were saved/) }) });
      await expect(R.preRollback(S43, x, E43())).rejects.toThrow(/rollback refused: 1 row\(s\) in salary_slip_templates/);
      expect(await R.inRolledBackSavepoint(x, (t) => t.exec(text().rollback))).toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/0143 rollback refused: salary slip template versions exist/) }) });
      expect(await x.query(`select version_no, created_by_name from salary_slip_templates`)).toEqual([{ version_no: 1, created_by_name: "Asha" }]);
    });
    expect(await runs()).toEqual(originalRuns);
  });

  it("deleting the employee who saved a version clears ONLY created_by_id (ON DELETE SET NULL, through the keep trigger): its number, settings, scope, name and time stay exactly as saved", async () => {
    await scratch(async (x) => {
      const temp = (await x.query<{ id: string }>(`insert into employees (name, email, role) values ('Temp Editor', 'temp-editor@example.test', 'both') returning id`))[0]!.id;
      await x.query(`insert into salary_slip_templates (version_no, settings, applies_to_earlier, created_by_id, created_by_name) values (1, '{"title":"v1","header":{"companyName":"JMT"}}', true, $1, 'Temp Editor'), (2, '{"title":"v2"}', false, $2, 'Asha')`, [temp, asha]);
      const read = () => x.query<Record<string, unknown>>(`select id, version_no, settings, applies_to_earlier, created_by_id, created_by_name, created_at from salary_slip_templates order by version_no`);
      const before = await read();
      expect(before.map((r) => r.created_by_id)).toEqual([temp, asha]);
      await x.query(`delete from employees where id = $1`, [temp]);
      expect(await read()).toEqual([{ ...before[0], created_by_id: null }, before[1]]);
      // Only the database's own SET NULL passes: clearing it by hand together with any other change is still refused.
      expect(await R.inRolledBackSavepoint(x, (t) => t.query(`update salary_slip_templates set created_by_id = null, created_by_name = 'Someone else' where version_no = 2`))).toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/kept as they were saved/) }) });
      expect(await read()).toEqual([{ ...before[0], created_by_id: null }, before[1]]);
    });
  });

  it("rollback before use, through the runner flow: back to EXACTLY the state after 0142 (155 rows, 0142 last; catalogue and data as before)", async () => {
    const log = quiet();
    expect(await writeFlow(real(), { id: "0143", action: "rollback" }, async (x) => `tables ${(await R.rollbackIn(S43, x, text().rollback, E43())).tables}`, (x) => R.verifyRolledBack(S43, x, E43()), log)).toEqual({ outcome: "ok", exitCode: 0 });
    expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([155, S43.predecessor, S43.predecessor]);
    expect((await R.tableCount(x0())).n).toBe(base);
    expect(await R.catalogue(S43, x0())).toBe(original);
    expect(await R.dataFingerprints(S43, x0())).toEqual(originalData);
    expect(await runs()).toEqual(originalRuns);
  });
});
