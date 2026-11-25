import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { plainStatementSavepoints } from "./_plain-savepoints";
import { closeGuarded, createTempDatabase, ensureRestRoles, openGuarded, realPgTarget, urlFor, type Guarded } from "./_real-pg";

// The COMPLETE 0138 → 0139 → 0140 → 0141 → 0142 chain on REAL PostgreSQL 17+, through the runners' own code: the 0138 /
// 0139 cores and the shared add-only engine (scripts/incentive-runner/addonly.ts), the runners' flow (flow.ts) and their
// exact transaction setup (session.ts: REPEATABLE READ, lock 5 s, statement 120 s, transaction 90 s), and the production
// apply body itself (cli.ts applyStep: postgres.js's own savepoint required, then applyIn) over this server's session.
// cli.ts's main() and connect() — the only code that reaches production — are never called, and nothing here reads
// .env.local.
//
// On a database built to production's 0137 state (0131–0137's own SQL, testimonials as 0068 created it, the ledger of
// every repository file up to 0137 — 150 rows, as production's — RLS on every table, the anon / authenticated roles)
// with existing data, it proves: the pins and the real-PostgreSQL object listings; order, counts and predecessors at
// every step; RLS and no REST access; PostgreSQL 17's transaction_timeout as the runners set it; the savepoint
// probes — the 2026-11-24 defect reproduced (postgres.js ends a transaction with ROLLBACK after ANY failed query, even
// one caught behind a hand-written SAVEPOINT) and its fix (the client's own savepoint: an expected refusal no longer
// undoes the apply, while an unexpected error still rolls back everything); a connection without a savepoint of its
// own, and written-out savepoints in the production apply step, refused before anything runs; data and schema
// preserved; lock waiting and lock timeout; the uncertain-commit path; rollback refused once used, and before use back
// to EXACTLY 0137.
//
// It runs ONLY through tests/integration/_real-pg.ts: TEST_PG_URL unset → SKIPPED (never passed, never on PGlite); set
// but unsafe → the run FAILS; the server must be PostgreSQL 17+ with no wms_demo% database; it creates ONE database of
// its own (wms_runners_chain_<random>) and drops only that. It also needs a SUPERUSER test role (one "used" state is
// made by bypassing triggers inside a rolled-back transaction) and the anon / authenticated roles (or
// TEST_PG_ALLOW_ROLES=create-missing). RUN on 2026-11-25 on approved throwaway PostgreSQL 17.6 clusters (127.0.0.1, their
// own data folders, removed afterwards): before the probe fix its 0140 apply ended in ROLLBACK after every in-transaction
// check passed, exactly as production's 0140 did on 2026-11-24; with the fix, 19 of 19 passed three times; THIS version
// (a connection must declare its savepoint; the production apply step accepts only postgres.js's own) passed 21 of 21,
// twice.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 300_000 });
const target = realPgTarget();

import postgres from "postgres";
import { isPgEnum } from "drizzle-orm/pg-core";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "@/db/schema";
import * as c137 from "@/scripts/incentive-0137/core";
import * as c138 from "@/scripts/incentive-0138/core";
import * as c139 from "@/scripts/incentive-0139/core";
import * as R from "@/scripts/incentive-runner/addonly";
import { applyStep } from "@/scripts/incentive-runner/cli";
import { readFlow, writeFlow, type Log, type Session } from "@/scripts/incentive-runner/flow";
import { execOf, sessionOver } from "@/scripts/incentive-runner/session";
import * as c40 from "@/scripts/incentive-0140/core";
import * as c41 from "@/scripts/incentive-0141/core";
import * as c42 from "@/scripts/incentive-0142/core";

const S40 = c40.SPEC, S41 = c41.SPEC, S42 = c42.SPEC;
const RAW = (dir: string, f: string) => readFileSync(resolve(__dirname, `../../db/${dir}/${f}`));
const LF = (dir: string, f: string) => R.canonicalBytes(RAW(dir, f)).toString("utf8");
const FILES = readdirSync(resolve(__dirname, "../../db/migrations")).filter((f) => f.endsWith(".sql")).sort();
const m138 = c138.pinned(c138.FILES.migration, RAW("migrations", c138.FILES.migration), c138.PINS.migration);
const r138 = c138.pinned(c138.FILES.rollback, RAW("rollback", c138.FILES.rollback), c138.PINS.rollback);
const m139 = c139.pinned(c139.FILES.migration, RAW("migrations", c139.FILES.migration), c139.PINS.migration);
const r139 = c139.pinned(c139.FILES.rollback, RAW("rollback", c139.FILES.rollback), c139.PINS.rollback);
const ref = c138.reference(c138.pinned(c138.FILES.m0136, RAW("migrations", c138.FILES.m0136), c138.PINS.m0136), c138.pinned(c138.FILES.m0137, RAW("migrations", c138.FILES.m0137), c138.PINS.m0137));
const text = (s: R.Spec) => ({ migration: R.pinned(s.files.migration, RAW("migrations", s.files.migration), s.pins.migration), rollback: R.pinned(s.files.rollback, RAW("rollback", s.files.rollback), s.pins.rollback) });

let guard: Guarded | undefined;
let DB_NAME = "";
let pool: postgres.Sql | undefined;
let base = 0;
let invoiceId = "";
let original = "";
let originalData: Record<string, string> = {};
/** The data as 0139 leaves it — production's state today — which 0140, 0141 and 0142 must each leave as it is. */
let dataBefore0140: Record<string, string> = {};
const SENTINEL = "__undo__";
const inTx = <T>(fn: (x: R.Exec) => Promise<T>) => pool!.begin("isolation level repeatable read", (tx) => fn(execOf(tx))) as Promise<T>;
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
/** The runners' own transaction setup, over this run's pool (never closed by a flow). */
const real = () => sessionOver(pool!, { end: false });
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
const E138 = (): c138.Expect => ({ ledger: { before: 150, after: 151 }, tables: base, role: false });
const E139 = (): c139.Expect => ({ ledger: { before: 151, after: 152 }, tables: base, role: false });
const E40 = (): R.Expect => ({ ledger: c40.PRODUCTION.ledger, tables: { before: base, after: base + 1 }, role: false });
const E41 = (): R.Expect => ({ ledger: c41.PRODUCTION.ledger, tables: { before: base + 1, after: base + 2 }, role: false });
const E42 = (): R.Expect => ({ ledger: c42.PRODUCTION.ledger, tables: { before: base + 2, after: base + 4 }, role: false });
const quiet = (): Log & { lines: string[] } => {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(`ERR ${l}`) };
};
const timed = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
  const t0 = Date.now();
  const r = await fn();
  const ms = Date.now() - t0;
  console.info(`${label}: ${ms} ms (transaction limit 90 000 ms)`);
  expect(ms).toBeLessThan(90_000);
  return r;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stillWaiting = async (p: Promise<unknown>, ms = 800) => {
  let settled = false;
  p.then(
    () => (settled = true),
    () => (settled = true),
  );
  await sleep(ms);
  return !settled;
};

describe.skipIf(!target)("0138 → 0142 runners on real PostgreSQL 17+", () => {
  beforeAll(async () => {
    guard = await openGuarded(target!);
    console.info(`real PostgreSQL target: ${guard.describe}`);
    if (!guard.superuser) throw new Error("this test needs a SUPERUSER role on the throwaway server (one 'used' state bypasses triggers inside a rolled-back transaction)");
    await ensureRestRoles(guard);
    DB_NAME = await createTempDatabase(guard, "wms_runners_chain");
    pool = postgres(urlFor(target!, DB_NAME), { max: 4, onnotice: () => {} });
    const enums = Object.fromEntries(Object.entries(schema).filter(([, v]) => isPgEnum(v)));
    const tables = {
      employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, fieldPermissionGrants: schema.fieldPermissionGrants,
      customerMasters: schema.customerMasters, vendorMasters: schema.vendorMasters, tallyImportBatches: schema.tallyImportBatches, tallyDocuments: schema.tallyDocuments, salesOrderPreclosures: schema.salesOrderPreclosures,
      products: schema.products, productCategories: schema.productCategories,
      customers: schema.customers, salesOrders: schema.salesOrders, invoices: schema.invoices, receipts: schema.receipts,
      leadBatches: schema.leadBatches, leadConversions: schema.leadConversions, clientMeetings: schema.clientMeetings,
      incentiveSchemes: schema.incentiveSchemes, ruleVersions: schema.ruleVersions, incentivePeriods: schema.incentivePeriods, incentiveLedger: schema.incentiveLedger, payoutRuns: schema.payoutRuns, incentiveAudit: schema.incentiveAudit,
    };
    await pool.unsafe("create extension if not exists pg_trgm");
    for (const s of await generateMigration(generateDrizzleJson({}), generateDrizzleJson({ ...enums, ...tables }))) {
      try {
        await pool.unsafe(s);
      } catch (e) {
        if (!(/FOREIGN KEY/i.test(s) && /does not exist/i.test((e as Error).message))) throw e;
      }
    }
    const t68 = LF("migrations", "0068_incentive_spine.sql");
    await pool.unsafe(t68.slice(t68.indexOf("CREATE TABLE IF NOT EXISTS testimonials ("), t68.indexOf("\n", t68.indexOf("CREATE INDEX IF NOT EXISTS testimonials_emp_period_idx"))));
    // Supabase's default: new tables are granted to the REST roles (the migrations then revoke them) — this database only.
    await pool.unsafe(`alter default privileges in schema public grant all on tables to anon, authenticated`);
    for (const f of FILES.filter((f) => f >= "0131" && f <= c138.FILES.m0137)) await pool.unsafe(LF("migrations", f));
    // The ledger as production's: every repository file up to 0137 (150), applied in order.
    await pool.unsafe(`create table public.__schema_applied (filename text primary key, applied_at timestamptz not null default now())`);
    for (const [i, f] of FILES.filter((f) => f <= c138.FILES.m0137).entries()) await pool.unsafe(`insert into public.__schema_applied (filename, applied_at) values ($1, timestamptz '2026-01-01 00:00:00+00' + make_interval(secs => $2))`, [f, i]);
    await pool.unsafe(`do $$ declare r record; begin for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop execute format('alter table public.%I enable row level security', r.relname); end loop; end $$;`);
    // Existing data every step must leave as it is: people, a customer, a sales invoice, Category F's Google record.
    const asha = (await pool`insert into employees (name, email, role) values ('Asha', 'asha@example.test', 'both') returning id`)[0]!.id as string;
    const ravi = (await pool`insert into employees (name, email, role) values ('Ravi', 'ravi@example.test', 'both') returning id`)[0]!.id as string;
    const cust = (await pool`insert into customer_masters (name, sales_rep_id, credit_period_days) values ('Cust A', ${asha}, 30) returning id`)[0]!.id as string;
    const batch = (await pool`insert into tally_import_batches (category, file_name, file_hash) values ('sales-invoices', 'f.xlsx', 'h') returning id`)[0]!.id as string;
    invoiceId = (await pool`insert into tally_documents (identity, document_type, document_no, document_no_key, document_date, financial_year, party_name, party_key, customer_master_id, total_paise, import_batch_id, source_row) values ('sales-invoices|INV 1', 'sales-invoices', 'INV 1', 'inv 1', '2026-04-05', '2026-27', 'Cust A', 'cust a', ${cust}, 100000, ${batch}, 1) returning id`)[0]!.id as string;
    const g = (await pool`insert into incentive_f_reviews (google_review_id, url_key, first_url, created_by_id, created_by_name) values ('ChTESTxxxxxx', 'google.com/maps/r/1', 'https://www.google.com/maps/r/1', ${asha}, 'Asha') returning id`)[0]!.id as string;
    await pool`insert into incentive_f_submissions (review_id, link_state, submitted_by_id, submitted_by_name, submitted_url, claimed_rating, claimed_published_on) values (${g}, 'new', ${asha}, 'Asha', 'https://www.google.com/maps/r/1', 5, '2026-10-05')`;
    await pool`insert into incentive_f_decisions (review_id, kind, rating, published_on, review_month, named_employee_ids, named_employee_names, reason, created_by_id, created_by_name) values (${g}, 'verify', 5, '2026-10-05', '2026-10-01', array[${asha}]::uuid[], array['Asha'], 'Checked the public review', ${ravi}, 'Ravi')`;
    base = (await R.tableCount(x0())).n;
    original = await R.catalogue(S42, x0());
    originalData = await R.dataFingerprints(S42, x0());
  });
  afterAll(async () => {
    await closeGuarded(guard, [pool]);
  });

  it("the target: a guarded PostgreSQL 17+ throwaway server, this run's own database, the REST roles present", async () => {
    expect(guard!.versionNum).toBeGreaterThanOrEqual(R.MIN_SERVER_VERSION_NUM);
    expect(await R.serverProblem(x0())).toBeNull();
    expect((await pool!`select count(*)::int n from pg_roles where rolname in ('anon', 'authenticated')`)[0]!.n).toBe(2);
    expect((await pool!`select current_database() d`)[0]!.d).toBe(DB_NAME);
  });

  it("every migration and rollback file is exactly its pin", () => {
    expect([c138.PINS.migration, c138.PINS.rollback, c139.PINS.migration, c139.PINS.rollback]).toEqual([R.sha256(R.canonicalBytes(RAW("migrations", c138.FILES.migration))), R.sha256(R.canonicalBytes(RAW("rollback", c138.FILES.rollback))), R.sha256(R.canonicalBytes(RAW("migrations", c139.FILES.migration))), R.sha256(R.canonicalBytes(RAW("rollback", c139.FILES.rollback)))]);
    for (const s of [S40, S41, S42]) expect([R.sha256(R.canonicalBytes(RAW("migrations", s.files.migration))), R.sha256(R.canonicalBytes(RAW("rollback", s.files.rollback)))]).toEqual([s.pins.migration, s.pins.rollback]);
  });

  it("the 0137 baseline: 0137's PGlite-taken listing matches real PostgreSQL; every later step is refused out of turn", async () => {
    expect(R.sha256(await c137.canonical0137(x0()))).toBe(c137.CANON_0137);
    await expect(inTx((x) => c139.preApply(x, E139(), ref))).rejects.toThrow();
    for (const [s, e] of [[S40, E40()], [S41, E41()], [S42, E42()]] as const) await expect(R.preApply(s, x0(), e)).rejects.toThrow(/the ledger has 150 rows/);
  });

  it("0138: preflight, apply, verify; its listing (CANON_0138) matches real PostgreSQL; data preserved", async () => {
    await expect(inTx((x) => c138.preApply(x, E138(), ref))).resolves.toBeDefined();
    await timed("apply 0138", () => inTx((x) => c138.applyIn(x, m138, E138(), ref)));
    expect((await inTx((x) => c138.verifyApplied(x, E138(), ref))).filter((c) => !c.ok)).toEqual([]);
    expect(R.sha256(await c138.canonical0138(x0()))).toBe(c138.CANON_0138);
    await expect(R.preApply(S40, x0(), E40())).rejects.toThrow(/the ledger has 151 rows/);
  });

  it("0139: preflight, apply, verify; its listing (CANON_0139) matches real PostgreSQL", async () => {
    await expect(inTx((x) => c139.preApply(x, E139(), ref))).resolves.toBeDefined();
    await timed("apply 0139", () => inTx((x) => c139.applyIn(x, m139, E139(), ref)));
    expect((await inTx((x) => c139.verifyApplied(x, E139(), ref))).filter((c) => !c.ok)).toEqual([]);
    expect(R.sha256(await c139.canonical0139(x0()))).toBe(c139.CANON_0139);
    // 0138 and 0139 ADD COLUMNS to Category F's two tables (claimed_kind; testimonial_kind, appreciated_…, confirmed_…,
    // evidence_…), so those rows' whole-row hashes change while the values they had don't (the rollback to 0137 at the
    // end gets 0137's hashes back exactly); every other table is untouched. 0140–0142 are held to THIS state.
    dataBefore0140 = await R.dataFingerprints(S42, x0());
    expect(Object.keys(dataBefore0140)).toEqual(Object.keys(originalData));
    expect(Object.keys(originalData).filter((k) => dataBefore0140[k] !== originalData[k])).toEqual(["incentive_f_decisions", "incentive_f_submissions"]);
  });

  it("the runners' transaction on PostgreSQL 17: REPEATABLE READ / READ ONLY with lock 5 s, statement 120 s, transaction 90 s / 180 s; transaction_timeout really ends a transaction", async () => {
    const w = await real().begin("write", (x) => x.query<Record<string, string>>(`select current_setting('transaction_isolation') i, current_setting('transaction_read_only') ro, current_setting('lock_timeout') l, current_setting('statement_timeout') s, current_setting('transaction_timeout') t`));
    expect(w[0]).toEqual({ i: "repeatable read", ro: "off", l: "5s", s: "2min", t: "90s" });
    const r = await real().begin("read", (x) => x.query<Record<string, string>>(`select current_setting('transaction_read_only') ro, current_setting('transaction_timeout') t`));
    expect(r[0]).toEqual({ ro: "on", t: "3min" });
    // A transaction longer than its transaction_timeout is ended by the server (its own connection, closed after).
    const one = postgres(urlFor(target!, DB_NAME), { max: 1, onnotice: () => {} });
    try {
      await expect(one.begin(async (tx) => {
        await tx.unsafe(`set local transaction_timeout = '1s'`);
        await tx.unsafe(`select pg_sleep(3)`);
      })).rejects.toThrow(/transaction timeout|terminat|connection/i);
    } finally {
      await one.end({ timeout: 1 }).catch(() => undefined);
    }
  });

  it("the 2026-11-24 failure, reproduced: postgres.js ends a transaction with ROLLBACK after ANY failed query — even one caught behind a hand-written SAVEPOINT", async () => {
    await expect(
      pool!.begin(async (tx) => {
        await tx.unsafe(`create table public.zz_probe_old (n int)`);
        await tx.unsafe(`savepoint p`);
        try {
          await tx.unsafe(`select 1/0`);
        } catch {
          await tx.unsafe(`rollback to savepoint p`);
        }
        await tx.unsafe(`insert into public.zz_probe_old values (1)`); // the server still accepts statements…
      }),
    ).rejects.toThrow(/division by zero/); // …but postgres.js rethrows the caught error and rolls everything back
    expect((await pool!`select to_regclass('public.zz_probe_old')::text t`)[0]!.t).toBeNull(); // nothing committed
  });

  it("…and through the runner: 0140 probed in written-out SAVEPOINT statements (the pre-fix probe — now PGlite's kind only, which production refuses) passes every in-transaction check, then ends OUTCOME UNKNOWN with nothing committed — the 2026-11-24 production report", async () => {
    expect(S40.probes.length).toBeGreaterThan(0); // with no probe nothing would fail, and this would COMMIT
    const ledgerBefore = await R.ledger(x0());
    const log = quiet();
    // The transaction's own connection object with SAVEPOINT written out over it — what the probe did before the fix.
    const r = await writeFlow(real(), { id: "0140", action: "apply" }, async (x) => `ledger ${(await R.applyIn(S40, plainStatementSavepoints(x), text(S40).migration, E40())).ledger}`, (x) => R.verifyApplied(S40, x, E40()), log);
    expect(r).toEqual({ outcome: "unknown", exitCode: 1 });
    const all = log.lines.join(" | ");
    expect(all).toContain(`in-transaction checks OK: ledger ${E40().ledger.after}`);
    expect(all).toMatch(/OUTCOME UNKNOWN — the COMMIT itself failed \(.*recorded on a Forms sales invoice/); // the probe's own, EXPECTED refusal
    expect(all).not.toMatch(/COMMITTED/);
    expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect(await R.ledger(x0())).toEqual(ledgerBefore);
    expect((await R.tableCount(x0())).n).toBe(base);
  });

  it("the fix: an expected refusal in the runner's own savepoint is caught, the transaction stays usable and COMMITS; a step that was accepted is rolled back too", async () => {
    await real().begin("write", async (x) => {
      await x.exec(`create table public.zz_probe_new (n int)`);
      const refused = await R.inRolledBackSavepoint(x, (t) => t.query(`select 1/0`));
      expect(refused.ok).toBe(false);
      expect(String((refused as { error: Error }).error.message)).toMatch(/division by zero/);
      const accepted = await R.inRolledBackSavepoint(x, (t) => t.exec(`insert into public.zz_probe_new values (2)`));
      expect(accepted).toEqual({ ok: true });
      await x.exec(`insert into public.zz_probe_new values (1)`); // usable after both
      expect(await x.query(`select n from public.zz_probe_new order by n`)).toEqual([{ n: 1 }]); // the accepted step left nothing
    });
    expect(await pool!`select n from public.zz_probe_new`).toEqual([{ n: 1 }]); // committed
    await pool!.unsafe(`drop table public.zz_probe_new`);
    expect((await R.tableCount(x0())).n).toBe(base);
  });

  it("an UNEXPECTED SQL error during 0140's apply rolls everything back: no 0140 table, function or trigger, the ledger unchanged — reported as ABORTED, never committed", async () => {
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
    const r = await writeFlow(real(), { id: "0140", action: "apply" }, async (x) => `ledger ${(await R.applyIn(S40, failing(x), text(S40).migration, E40())).ledger}`, (x) => R.verifyApplied(S40, x, E40()), log);
    expect(r).toEqual({ outcome: "aborted", exitCode: 1 });
    expect(log.lines.join(" | ")).toMatch(/ABORTED \(nothing committed\): division by zero/);
    expect(log.lines.join(" | ")).not.toMatch(/COMMITTED/);
    expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect(await R.ledger(x0())).toEqual(ledgerBefore);
    expect((await R.tableCount(x0())).n).toBe(base);
    expect(await R.catalogue(S42, x0())).not.toMatch(/incentive_calc_b_invoice_review/);
  });

  it("an unexpected SQL error AFTER every safeguard was probed in its savepoint still rolls back EVERYTHING: the migration, the ledger row", async () => {
    const ledgerBefore = await R.ledger(x0());
    let savepoints = 0;
    // A real PostgreSQL error on the first query after the probes (the ledger re-check).
    const failAfterProbes = (x: R.SavepointExec): R.SavepointExec => ({
      query: async <T>(t: string, p?: unknown[]) => {
        if (savepoints > 0) await x.query(`select 1/0`);
        return x.query<T>(t, p);
      },
      exec: x.exec,
      savepoints: x.savepoints,
      savepoint: <T>(fn: (t: R.Exec) => Promise<T>) => {
        savepoints++;
        return x.savepoint(fn);
      },
    });
    const log = quiet();
    const r = await writeFlow(real(), { id: "0140", action: "apply" }, async (x) => `ledger ${(await R.applyIn(S40, failAfterProbes(R.requireNativeSavepoints(x)), text(S40).migration, E40())).ledger}`, (x) => R.verifyApplied(S40, x, E40()), log);
    expect(savepoints).toBe(S40.probes.length); // every safeguard was probed — and refused as it must — before the error
    expect(r).toEqual({ outcome: "aborted", exitCode: 1 });
    expect(log.lines.join(" | ")).toMatch(/ABORTED \(nothing committed\): division by zero/);
    expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect(await R.ledger(x0())).toEqual(ledgerBefore);
    expect((await R.tableCount(x0())).n).toBe(base);
  });

  it("a safeguard that refuses for ANOTHER reason, or doesn't refuse at all, still fails the apply — and nothing is committed", async () => {
    const ledgerBefore = await R.ledger(x0());
    const cases: [string, R.Spec, RegExp][] = [
      ["another reason", { ...S40, probes: S40.probes.map((p) => ({ ...p, refusal: /a reason no safeguard gives/ })) }, /refused for another reason: .*recorded on a Forms sales invoice/],
      ["not refused", { ...S40, probes: S40.probes.map((p) => ({ ...p, sql: "select 1", params: [] })) }, /did NOT refuse what it must/],
    ];
    for (const [label, spec, why] of cases) {
      const log = quiet();
      const r = await writeFlow(real(), { id: "0140", action: "apply" }, async (x) => `ledger ${(await R.applyIn(spec, x, text(S40).migration, E40())).ledger}`, (x) => R.verifyApplied(S40, x, E40()), log);
      expect([label, r]).toEqual([label, { outcome: "aborted", exitCode: 1 }]);
      expect(log.lines.join(" | ")).toMatch(why);
      expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
      expect(await R.ledger(x0())).toEqual(ledgerBefore);
    }
    expect((await R.tableCount(x0())).n).toBe(base);
  });

  it("before anything runs, the PRODUCTION apply step (cli.ts applyStep) refuses written-out savepoints (PGlite's kind) and a connection with none, and the runner refuses one with none — on a real session, nothing sent, nothing committed", async () => {
    const ledgerBefore = await R.ledger(x0());
    const cases: [string, (x: R.Exec, seen: string[]) => Promise<string>, RegExp][] = [
      ["production · written-out savepoints", (x, seen) => applyStep(S40, plainStatementSavepoints(recording(x, seen)), text(S40).migration, E40()), /ABORTED \(nothing committed\): the production runner probes the safeguards only in postgres\.js's own savepoint \(session\.ts\); this connection offers "plain-statements" — refused before the migration ran/],
      ["production · no savepoint", (x, seen) => applyStep(S40, recording(x, seen), text(S40).migration, E40()), /ABORTED \(nothing committed\): the production runner .* this connection offers none — refused before the migration ran/],
      ["runner · no savepoint", async (x, seen) => `ledger ${(await R.applyIn(S40, recording(x, seen), text(S40).migration, E40())).ledger}`, /ABORTED \(nothing committed\): the connection has no savepoint of its own .* there is no fallback/],
    ];
    for (const [label, body, why] of cases) {
      const seen: string[] = [];
      const log = quiet();
      const r = await writeFlow(real(), { id: "0140", action: "apply" }, (x) => body(x, seen), (x) => R.verifyApplied(S40, x, E40()), log);
      expect([label, r]).toEqual([label, { outcome: "aborted", exitCode: 1 }]);
      expect(log.lines.join(" | ")).toMatch(why);
      expect([label, seen]).toEqual([label, []]); // not one statement through the connection — not even the lock
      expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
      expect(await R.ledger(x0())).toEqual(ledgerBefore);
    }
    expect((await R.tableCount(x0())).n).toBe(base);
  });

  it("order at 0139 (152 rows): only 0140 is next — 0141 and 0142 are refused, through the production apply step too", async () => {
    await expect(R.preApply(S41, x0(), E41())).rejects.toThrow(/the ledger has 152 rows; expected 153/);
    await expect(R.preApply(S42, x0(), E42())).rejects.toThrow(/the ledger has 152 rows; expected 154/);
    const log = quiet();
    expect(await writeFlow(real(), { id: "0142", action: "apply" }, (x) => applyStep(S42, x, text(S42).migration, E42()), (x) => R.verifyApplied(S42, x, E42()), log)).toEqual({ outcome: "aborted", exitCode: 1 });
    expect(log.lines.join(" | ")).toMatch(/ABORTED \(nothing committed\): the ledger has 152 rows; expected 154/);
    expect(await R.present(S42, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect((await R.ledger(x0())).files.length).toBe(152);
  });

  it("nothing is weakened: a text that isn't its pin, a missing dependency, a non-production target and a missing approval are all still refused", async () => {
    expect(() => R.pinned(S40.files.migration, Buffer.concat([RAW("migrations", S40.files.migration), Buffer.from("\n-- one more line")]), S40.pins.migration)).toThrow(/is not the pinned/);
    expect(() => R.pinned(S40.files.rollback, Buffer.from("select 1;"), S40.pins.rollback)).toThrow(/is not the pinned/);
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = $1`, ["0134_incentive_category_b.sql"]);
      await expect(R.preApply(S40, x, { ...E40(), ledger: { before: 151, after: 152 } })).rejects.toThrow(/0140 needs 0134_incentive_category_b\.sql recorded first/);
    });
    // The command line connects only to production's exact fingerprint on a Supabase host: this server is refused.
    expect(() => R.assertProduction(process.env.TEST_PG_URL!)).toThrow();
    const { approvalProblem } = await import("@/scripts/incentive-runner/flow");
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true }, {}, { id: "0140", fingerprint: R.PRODUCTION_FINGERPRINT, pins: S40.pins, mode: "apply" })).toMatch(/must both equal the pinned migration sha256/);
    await expect(R.preApply(S40, x0(), E40())).resolves.toBeDefined(); // and the real preconditions still hold here
  });

  it("0140 through the runner flow and the PRODUCTION apply step: preflight, apply (every safeguard probed in postgres.js's own savepoint), verify; its listing matches real PostgreSQL", async () => {
    const pre = quiet();
    expect(await readFlow(real(), "PREFLIGHT", async (x) => `ok ${(await R.preApply(S40, x, E40())).ledger.length}`, pre)).toEqual({ outcome: "ok", exitCode: 0 });
    const log = quiet();
    const r = await timed("apply 0140 (flow)", () => writeFlow(real(), { id: "0140", action: "apply" }, (x) => applyStep(S40, x, text(S40).migration, E40()), (x) => R.verifyApplied(S40, x, E40()), log));
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(log.lines.join(" | ")).toMatch(/in-transaction checks OK: .* every safeguard refused its probe .* ledger 153 \| COMMITTED/);
    expect(R.sha256(await R.listing(S40, x0()))).toBe(S40.canon);
    expect(await R.data(S40, x0())).toBeNull(); // the probe left nothing behind
    // Order: now 0141 is next — 0142 is still refused, and 0140 can't be applied again.
    await expect(R.preApply(S42, x0(), E42())).rejects.toThrow(/the ledger has 153 rows; expected 154/);
    await expect(R.preApply(S40, x0(), E40())).rejects.toThrow(/0140 \(or a later file\) is already recorded/);
  });

  it("0141 with an UNCERTAIN commit: reported UNKNOWN, nothing more run; the preflight then refuses and the verification passes", async () => {
    const lost: Session = {
      begin: async (kind, fn) => {
        const out = await real().begin(kind, fn);
        if (kind === "write") throw new Error("connection lost during COMMIT");
        return out;
      },
      end: async () => {},
    };
    const log = quiet();
    let verified = false;
    expect(await writeFlow(lost, { id: "0141", action: "apply" }, (x) => applyStep(S41, x, text(S41).migration, E41()), async () => ((verified = true), []), log)).toEqual({ outcome: "unknown", exitCode: 1 });
    expect(verified).toBe(false);
    expect(log.lines.join(" | ")).toMatch(/OUTCOME UNKNOWN .* Do not retry/);
    const pre = quiet();
    expect(await readFlow(real(), "PREFLIGHT", async (x) => `ok ${(await R.preApply(S41, x, E41())).ledger.length}`, pre)).toEqual({ outcome: "failed", exitCode: 1 });
    expect(pre.lines.join()).toMatch(/0141 \(or a later file\) is already recorded/);
    const v = quiet();
    expect(await readFlow(real(), "VERIFICATION", (x) => R.verifyApplied(S41, x, E41()), v)).toEqual({ outcome: "ok", exitCode: 0 });
    expect(R.sha256(await R.listing(S41, x0()))).toBe(S41.canon);
  });

  it("0142, last: through the flow; the final ledger and schema: 155 rows with 0142 last, every object as pinned, RLS on and no REST access, data preserved", async () => {
    const log = quiet();
    const r = await timed("apply 0142 (flow)", () => writeFlow(real(), { id: "0142", action: "apply" }, (x) => applyStep(S42, x, text(S42).migration, E42()), (x) => R.verifyApplied(S42, x, E42()), log));
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(R.sha256(await R.listing(S42, x0()))).toBe(S42.canon);
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([155, S42.files.migration, S42.files.migration]);
    expect((await R.tableCount(x0())).n).toBe(base + 4);
    for (const t of [...S40.newTables, ...S41.newTables, ...S42.newTables]) {
      const [s] = await pool!<{ rls: boolean; anon: boolean; auth: boolean }[]>`select c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'SELECT') anon, has_table_privilege('authenticated', c.oid, 'SELECT') auth from pg_class c where c.relname = ${t} and c.relnamespace = 'public'::regnamespace`;
      expect([t, s]).toEqual([t, { rls: true, anon: false, auth: false }]);
    }
    const now = await R.dataFingerprints(S42, x0());
    expect(Object.fromEntries(Object.entries(now).filter(([k]) => k in dataBefore0140))).toEqual(dataBefore0140); // as 0139 left it
    for (const s of [S40, S41, S42]) expect(await R.data(s, x0())).toBeNull(); // and the probes left nothing in the new tables
  });

  it("while a commit transaction holds the runner's locks, a concurrent writer WAITS; with a short lock_timeout it is refused; it proceeds once the lock is released", async () => {
    const s1 = await pool!.reserve();
    const s2 = await pool!.reserve();
    const s3 = await pool!.reserve();
    try {
      await s1`begin isolation level repeatable read`;
      await R.lockFor(S42, { query: async <T>(t: string, p: unknown[] = []) => (await s1.unsafe(t, p as never[])) as unknown as T[], exec: async (t: string) => void (await s1.unsafe(t)) });
      const t0 = Date.now();
      const writer = s2`update incentive_calc_periods set updated_at = updated_at where false`.then(
        () => Date.now() - t0,
        (e: Error) => e.message,
      );
      expect(await stillWaiting(writer)).toBe(true);
      await s3`begin`;
      await s3`set local lock_timeout = '300ms'`;
      await expect(s3`update incentive_calc_approvals set reason = reason where false`).rejects.toThrow(/lock timeout/);
      await s3`rollback`;
      await s1`rollback`;
      const waited = await writer;
      expect(typeof waited).toBe("number");
      console.info(`a writer waited ${String(waited)} ms for the runner's lock`);
    } finally {
      s1.release();
      s2.release();
      s3.release();
    }
  });

  it("rollback refused once used (0142, 0141, 0140): by the runner and by the rollback SQL itself", async () => {
    await scratch(async (x) => {
      await x.query(`insert into incentive_calc_a_reviews (document_id, hold_code, decision, reason, created_by_name) values ($1, 'credit-note-unlinked', 'acknowledged', 'used', 'x')`, [invoiceId]);
      await expect(R.preRollback(S42, x, E42())).rejects.toThrow(/rollback refused: 1 row\(s\) in incentive_calc_a_reviews/);
      await expect(x.exec(text(S42).rollback)).rejects.toThrow(/0142 rollback refused/);
    });
    await scratch(async (x) => {
      await x.exec(`set local session_replication_role = replica`); // superuser, this rolled-back transaction only
      await x.query(`insert into incentive_calc_carry_writeoffs (kind, lot_id, employee_name, amount_paise, reason, created_by_name) values ('request', gen_random_uuid(), 'x', 1, 'used', 'x')`);
      await x.exec(`set local session_replication_role = origin`);
      await expect(x.exec(text(S41).rollback)).rejects.toThrow(/0141 rollback refused/);
    });
    await scratch(async (x) => {
      await x.query(`insert into incentive_calc_b_invoice_reviews (invoice_document_id, decision, reason, created_by_name) values ($1, 'not-category-b', 'used', 'x')`, [invoiceId]);
      await expect(x.exec(text(S40).rollback)).rejects.toThrow(/0140 rollback refused/);
    });
  });

  it("rollback before use, in reverse order only: 0142 (flow), 0141, 0140, 0139, 0138 — back to EXACTLY 0137", async () => {
    await expect(inTx((x) => R.rollbackIn(S41, x, text(S41).rollback, E41()))).rejects.toThrow(/the ledger must end with 0141/);
    const log = quiet();
    expect(await writeFlow(real(), { id: "0142", action: "rollback" }, async (x) => `tables ${(await R.rollbackIn(S42, x, text(S42).rollback, E42())).tables}`, (x) => R.verifyRolledBack(S42, x, E42()), log)).toEqual({ outcome: "ok", exitCode: 0 });
    await timed("rollback 0141", () => inTx((x) => R.rollbackIn(S41, x, text(S41).rollback, E41())));
    await timed("rollback 0140", () => inTx((x) => R.rollbackIn(S40, x, text(S40).rollback, E40())));
    await timed("rollback 0139", () => inTx((x) => c139.rollbackIn(x, r139, E139(), ref)));
    await timed("rollback 0138", () => inTx((x) => c138.rollbackIn(x, r138, E138(), ref)));
    expect(R.sha256(await c137.canonical0137(x0()))).toBe(c137.CANON_0137);
    expect(await R.catalogue(S42, x0())).toBe(original);
    expect(await R.dataFingerprints(S42, x0())).toEqual(originalData);
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1)]).toEqual([150, c138.FILES.m0137]);
  });
});
