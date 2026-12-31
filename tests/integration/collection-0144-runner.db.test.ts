import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The pinned runner of 0144 (Collection Done / Payment Done → Collection Logs: scripts/collection-0144 on the shared
// engine, scripts/incentive-runner/{addonly,flow}.ts — a constraint-change migration, Spec.alters), proven on an
// in-memory PGlite database at production's state after 0143: the ledger holding exactly the repository's 156 migration
// files before 0144 (as production's), collection_closures created by 0119's own SQL with ₹0 episodes open and
// reopened, RLS on every table, the REST roles present with Supabase's default grants. PGlite proves the LOGIC (pins,
// order, the exact before / after listings, the probes, the existing-row check, rollback refusal, data preservation) —
// never real-PostgreSQL behaviour. Its probes run in PGlite's written-out savepoints (./_plain-savepoints), a kind the
// production runner refuses. No connection, no .env, no shared or production database; the command line is never run.
import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import { plainStatementSavepoints } from "./_plain-savepoints";
import * as R from "@/scripts/incentive-runner/addonly";
import { readFlow, writeFlow, type Log, type Session } from "@/scripts/incentive-runner/flow";
import * as c44 from "@/scripts/collection-0144/core";

type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
const S44 = c44.SPEC;
const A = S44.alters!;
const RAW = (dir: string, f: string) => readFileSync(resolve(__dirname, `../../db/${dir}/${f}`));
const LF = (dir: string, f: string) => R.canonicalBytes(RAW(dir, f)).toString("utf8");
const text = () => ({ migration: R.pinned(S44.files.migration, RAW("migrations", S44.files.migration), S44.pins.migration), rollback: R.pinned(S44.files.rollback, RAW("rollback", S44.files.rollback), S44.pins.rollback) });
const FILES = readdirSync(resolve(__dirname, "../../db/migrations")).filter((f) => f.endsWith(".sql")).sort();
const BEFORE_0144 = FILES.filter((f) => f < "0144");
const SENTINEL = "__undo__";
type Q = { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }>; exec: (t: string) => Promise<unknown> };
const execOf = (q: Q): R.SavepointExec => plainStatementSavepoints({ query: async <T>(t: string, p: unknown[] = []) => (await q.query(t, p)).rows as T[], exec: async (t: string) => void (await q.exec(t)) });
const inTx = <T>(fn: (x: R.Exec) => Promise<T>) => pg.transaction(async (tx) => fn(execOf(tx as unknown as Q)));
/** Runs `fn` in a transaction that is ALWAYS rolled back (whatever it did is undone). */
const scratch = (fn: (x: R.Exec) => Promise<void>) =>
  pg
    .transaction(async (tx) => {
      await fn(execOf(tx as unknown as Q));
      throw new Error(SENTINEL);
    })
    .catch((e: Error) => {
      if (e.message !== SENTINEL) throw e;
    });
const x0 = () => execOf(pg as unknown as Q);
/** A session over PGlite (the runner's flow needs one). */
const session = (): Session => ({ begin: (_kind, fn) => inTx(fn), end: async () => {} });
const quiet = (): Log & { lines: string[] } => {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(`ERR ${l}`) };
};
let base = 0;
/** Production's ledger counts and exact file set (the fixture's ledger is built to match); the fixture's table count. */
const E44 = (): R.Expect => ({ ledger: c44.PRODUCTION.ledger, tables: { before: base, after: base }, role: false });
let original = ""; // the catalogue outside 0144's replaced objects, as after 0143
let originalData: Record<string, string> = {};
const closures = async (x: R.Exec = x0()) => x.query(`select id, company_id, closed_at, close_reason, close_source_key, close_source_ref, final_outstanding::text fo, final_debit::text fd, final_credit::text fc, as_of_date, closed_by_id, reopened_at, reopen_reason, reopen_source_ref, reopened_by_id from collection_closures order by closed_at, id`);
let originalClosures: unknown[] = [];
const co: Record<string, string> = {};
let emp = "";

/** collection_closures's replaced constraints in PRODUCTION, read only on 2026-12-09 (pg_get_constraintdef, all validated). */
const PRODUCTION_0119 = {
  collection_closures_close_reason_check: "CHECK ((close_reason = 'outstanding_zero'::text))",
  collection_closures_reopen_reason_check: "CHECK (((reopen_reason IS NULL) OR (reopen_reason = 'outstanding_positive'::text)))",
  collection_closures_zero_check: "CHECK (((close_reason <> 'outstanding_zero'::text) OR (final_outstanding = (0)::numeric)))",
};
/** The app's own test that 0144 is applied (lib/queries/collection-closures-write.ts completionRulesInstalled). */
const APP_DETECTS_0144 = `select count(*)::int as n from pg_constraint where conrelid = to_regclass('public.collection_closures') and ((conname = 'collection_closures_close_reason_check' and pg_get_constraintdef(oid) like '%collection_done%') or (conname = 'collection_closures_reopen_reason_check' and pg_get_constraintdef(oid) like '%listed_in_upload%'))`;
const appDetects = async (x: R.Exec = x0()) => (await x.query<{ n: number }>(APP_DETECTS_0144))[0]!.n === 2;

beforeAll(async () => {
  const made = await createTestDb({ employees: schema.employees, customerMasters: schema.customerMasters, collectionMasterImports: schema.collectionMasterImports, collectionMasterCompanies: schema.collectionMasterCompanies });
  pg = made.pg;
  // Supabase's default: a new table is granted to the REST roles (0119 revokes them for its own table).
  await pg.exec(`create role anon nologin; create role authenticated nologin; alter default privileges in schema public grant all on tables to anon, authenticated;`);
  // collection_closures exactly as production's: 0119's own SQL (db/schema.ts already declares 0144's rules).
  await pg.exec(LF("migrations", "0119_collection_closures.sql"));
  // The ledger as production's after 0143: every repository file before 0144, recorded in order (applied_at increasing).
  await pg.exec(`create table public.__schema_applied (filename text primary key, applied_at timestamptz not null default now())`);
  for (const [i, f] of BEFORE_0144.entries()) await pg.query(`insert into public.__schema_applied (filename, applied_at) values ($1, timestamptz '2026-01-01 00:00:00+00' + make_interval(secs => $2))`, [f, i]);
  await pg.exec(`do $$ declare r record; begin for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop execute format('alter table public.%I enable row level security', r.relname); end loop; end $$;`);
  // Existing episodes every step must leave exactly as they are: ₹0 closures open, one reopened by a non-zero figure.
  emp = (await pg.query<{ id: string }>(`insert into employees (name, email, role) values ('Asha', 'asha@example.test', 'both') returning id`)).rows[0]!.id;
  for (const name of ["Alpha Traders", "Beta Works", "Gamma Agencies", "Delta Stores"]) co[name] = (await pg.query<{ id: string }>(`insert into collection_master_companies (company_name, name_key) values ($1, $2) returning id`, [name, name.toLowerCase().replace(/[^a-z0-9]/g, "")])).rows[0]!.id;
  await pg.query(`insert into collection_closures (company_id, close_reason, close_source_key, close_source_ref, final_outstanding, final_debit, final_credit, closed_at) values ($1, 'outstanding_zero', 'balance-upload', 'snap-1', 0, 0, 0, '2026-10-01'), ($2, 'outstanding_zero', 'balance-upload', 'snap-1', 0, 0, null, '2026-10-01'), ($3, 'outstanding_zero', 'balance-upload', 'snap-1', 0, null, null, '2026-10-01')`, [co["Alpha Traders"], co["Beta Works"], co["Gamma Agencies"]]);
  await pg.query(`update collection_closures set reopened_at = '2026-11-01', reopen_reason = 'outstanding_positive', reopen_source_ref = 'snap-2' where company_id = $1`, [co["Beta Works"]]);
  base = (await R.tableCount(x0())).n;
  original = await R.catalogue(S44, x0());
  originalData = await R.dataFingerprints(S44, x0());
  originalClosures = await closures();
}, 300_000);
afterAll(async () => {
  await pg?.close();
});

describe("pins, files and the sequence", () => {
  it("each pin is its file's canonical (LF) bytes; a CRLF checkout matches; a changed byte, another migration's text, or transaction control is refused", () => {
    expect(R.sha256(R.canonicalBytes(RAW("migrations", S44.files.migration)))).toBe(S44.pins.migration);
    expect(R.sha256(R.canonicalBytes(RAW("rollback", S44.files.rollback)))).toBe(S44.pins.rollback);
    const crlf = Buffer.from(LF("migrations", S44.files.migration).replace(/\n/g, "\r\n"), "utf8");
    expect(R.pinned(S44.files.migration, crlf, S44.pins.migration)).toBe(LF("migrations", S44.files.migration));
    const changed = Buffer.from(LF("migrations", S44.files.migration).replace("'outstanding_positive', 'listed_in_upload'", "'outstanding_positive', 'anything'"), "utf8");
    expect(changed.toString("utf8")).not.toBe(LF("migrations", S44.files.migration));
    expect(() => R.pinned(S44.files.migration, changed, S44.pins.migration)).toThrow(/is not the pinned/);
    const rollbackChanged = Buffer.from(LF("rollback", S44.files.rollback).replace("IF EXISTS (SELECT 1", "IF EXISTS (SELECT 0"), "utf8");
    expect(() => R.pinned(S44.files.rollback, rollbackChanged, S44.pins.rollback)).toThrow(/is not the pinned/);
    expect(() => R.pinned(S44.files.migration, RAW("migrations", "0143_salary_slip_templates.sql"), S44.pins.migration)).toThrow(/is not the pinned/);
    const withCommit = Buffer.from(`${LF("migrations", S44.files.migration)}\nCOMMIT;\n`, "utf8");
    expect(() => R.pinned(S44.files.migration, withCommit, R.sha256(R.canonicalBytes(withCommit)))).toThrow(/must not contain its own transaction control/);
  });
  it("the sequence: 0143 → 0144, followed only by 0145 (Customer Master) and 0146 (Vendor Master); production 156 → 157 ledger rows (exactly the repository's files before it), 175 → 175 tables, PostgreSQL 17.6, port 6543", () => {
    expect(S44.predecessor).toBe("0143_salary_slip_templates.sql");
    // 0145 (Customer Master import and duplicate flags) and 0146 (Vendor Master) need nothing from 0144 and are each
    // applied by hand, as one file.
    expect(FILES.filter((f) => f > S44.files.migration)).toEqual(["0145_customer_import_duplicates.sql", "0146_vendor_master.sql", "0147_hr_module.sql", "0148_collection_commitment_payments.sql", "0149_product_master_tally.sql"]);
    expect(FILES[FILES.indexOf(S44.predecessor) + 1]).toBe(S44.files.migration);
    expect(c44.PRODUCTION).toEqual({ ledger: { before: 156, after: 157, names: R.ledgerNames(BEFORE_0144) }, tables: { before: 175, after: 175 }, role: true, serverVersionNum: 170006, port: "6543" });
    expect(BEFORE_0144).toHaveLength(156);
    expect(S44.requiredFiles.every((f) => FILES.includes(f))).toBe(true);
    expect(S44.requiredFiles).toEqual(expect.arrayContaining(["0119_collection_closures.sql", S44.predecessor]));
    expect([S44.newTables, S44.newFns, S44.newTriggersOnExisting, S44.lockTables]).toEqual([[], [], [], ["collection_closures"]]);
    expect([A.table, A.constraints, A.columns]).toEqual(["collection_closures", ["collection_closures_close_reason_check", "collection_closures_reopen_reason_check", "collection_closures_zero_check"], ["final_outstanding"]]);
  });
  it("the migration only replaces those three constraints and that NOT NULL — every statement an ALTER TABLE of collection_closures, no row written", () => {
    const statements = LF("migrations", S44.files.migration).replace(/--[^\n]*/g, "").split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    expect(statements.map((s) => s.replace(/ CHECK \(.*$/, " CHECK (…)"))).toEqual([
      `ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_close_reason_check"`,
      `ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_close_reason_check" CHECK (…)`,
      `ALTER TABLE "collection_closures" ALTER COLUMN "final_outstanding" DROP NOT NULL`,
      `ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_zero_check"`,
      `ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_zero_check" CHECK (…)`,
      `ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_reopen_reason_check"`,
      `ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_reopen_reason_check" CHECK (…)`,
    ]);
  });
  it("matches the confirmed workflow: the app writes only outstanding_zero / collection_done and outstanding_positive; 'listed_in_upload' is kept because the app's own check that 0144 is applied needs it", () => {
    const writer = readFileSync(resolve(__dirname, "../../lib/queries/collection-closures-write.ts"), "utf8");
    const written = [...writer.matchAll(/(closeReason|reopenReason): "([a-z_]+)" as const/g)].map((m) => `${m[1]}=${m[2]}`).sort();
    expect([...new Set(written)]).toEqual(["closeReason=collection_done", "closeReason=outstanding_zero", "reopenReason=outstanding_positive"]);
    expect(writer).toContain("pg_get_constraintdef(oid) like '%collection_done%'");
    expect(writer).toContain("pg_get_constraintdef(oid) like '%listed_in_upload%'");
    expect(writer.replace(/\s+/g, " ")).toContain("return Number(rowsOf(res)[0]?.n ?? 0) === 2;");
    const backfill = readFileSync(resolve(__dirname, "../../lib/collections/balances/logs-backfill.ts"), "utf8");
    expect(backfill).not.toMatch(/listed_in_upload|collection_done/);
  });
});

describe("at production's state after 0143 (156 rows): only 0144 is next, and only with everything it needs", () => {
  it("PGlite renders 0119's replaced constraints exactly as production does; the whole table as 0119 left it is the pinned 'before'", async () => {
    const L = JSON.parse(await R.alteredListing(A, x0())) as { cols: Record<string, unknown>[]; cons: { conname: string; contype: string; def: string; v: boolean }[] };
    expect(Object.fromEntries(L.cons.map((c) => [c.conname, c.def]))).toEqual(PRODUCTION_0119);
    expect(L.cons.every((c) => c.contype === "c" && c.v === true)).toBe(true);
    expect(L.cols).toEqual([{ c: "final_outstanding", type: "numeric(16,2)", nn: true, d: "" }]);
    // The whole table, in words — what production's must be, exactly, for the preflight to pass.
    const T = JSON.parse(await R.tableListing(A, x0())) as { cols: { c: string; type: string; nn: boolean; d: string }[]; cons: { conname: string; def: string }[]; idx: { indexdef: string }[]; trig: unknown[]; sec: unknown[] };
    expect(T.cols.map((c) => `${c.c} ${c.type}${c.nn ? " not null" : ""}${c.d ? ` default ${c.d}` : ""}`)).toEqual([
      "id uuid not null default gen_random_uuid()",
      "company_id uuid not null",
      "closed_at timestamp with time zone not null default now()",
      "close_reason text not null",
      "close_source_key text not null",
      "close_source_ref text",
      "final_outstanding numeric(16,2) not null",
      "final_debit numeric(16,2)",
      "final_credit numeric(16,2)",
      "as_of_date date",
      "closed_by_id uuid",
      "reopened_at timestamp with time zone",
      "reopen_reason text",
      "reopen_source_ref text",
      "reopened_by_id uuid",
    ]);
    expect(T.cons.map((c) => `${c.conname} ${c.def}`)).toEqual([
      "collection_closures_close_reason_check CHECK ((close_reason = 'outstanding_zero'::text))",
      "collection_closures_closed_by_id_fkey FOREIGN KEY (closed_by_id) REFERENCES employees(id) ON DELETE SET NULL",
      "collection_closures_company_id_fkey FOREIGN KEY (company_id) REFERENCES collection_master_companies(id) ON DELETE RESTRICT",
      "collection_closures_pkey PRIMARY KEY (id)",
      "collection_closures_reopen_check CHECK ((((reopened_at IS NULL) AND (reopen_reason IS NULL) AND (reopen_source_ref IS NULL) AND (reopened_by_id IS NULL)) OR ((reopened_at IS NOT NULL) AND (reopen_reason IS NOT NULL) AND (reopened_at >= closed_at))))",
      "collection_closures_reopen_reason_check CHECK (((reopen_reason IS NULL) OR (reopen_reason = 'outstanding_positive'::text)))",
      "collection_closures_reopened_by_id_fkey FOREIGN KEY (reopened_by_id) REFERENCES employees(id) ON DELETE SET NULL",
      "collection_closures_source_key_check CHECK ((btrim(close_source_key) <> ''::text))",
      "collection_closures_zero_check CHECK (((close_reason <> 'outstanding_zero'::text) OR (final_outstanding = (0)::numeric)))",
    ]);
    expect(T.idx.map((i) => i.indexdef)).toEqual([
      "CREATE INDEX collection_closures_closed_at_idx ON public.collection_closures USING btree (closed_at DESC)",
      "CREATE INDEX collection_closures_company_idx ON public.collection_closures USING btree (company_id, closed_at DESC)",
      "CREATE UNIQUE INDEX collection_closures_one_open_uq ON public.collection_closures USING btree (company_id) WHERE (reopened_at IS NULL)",
      "CREATE UNIQUE INDEX collection_closures_pkey ON public.collection_closures USING btree (id)",
    ]);
    expect([T.trig, T.sec]).toEqual([[], [{ k: "r", rls: true, f: false, pol: 0, rest: false }]]);
    expect(R.sha256(await R.tableListing(A, x0()))).toBe(A.before);
    expect(await appDetects()).toBe(false); // the app keeps today's rules until 0144 is applied
  });
  it("accepted: 156 rows, exactly the repository's files before 0144, 0143 last by name and as the most recently applied; the replaced objects as before; every existing row within 0144's rules", async () => {
    const pre = await R.preApply(S44, x0(), E44());
    expect([pre.ledger.length, pre.ledger.at(-1), pre.tables.n]).toEqual([156, S44.predecessor, base]);
    expect(pre.notes).toEqual([
      "collection_closures's whole definition exactly as before 0144",
      "3 existing collection_closures rows all within 0144's rules (close_reason, final_outstanding and reopen_reason as 0144 allows them)",
    ]);
    expect(await R.present(S44, x0())).toEqual({ tables: [], fns: [], triggers: [], altered: "as before" });
  });
  it("refused when 0143 isn't last or isn't the most recent, a dependency is missing, the count is off — or ANY migration is unexpected", async () => {
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = $1`, [S44.predecessor]);
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_filler.sql', '2025-01-01')`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/last file is 0142_incentive_category_a_safeguards.sql; 0143_salary_slip_templates.sql must be last/);
    });
    await scratch(async (x) => {
      await x.query(`update public.__schema_applied set applied_at = now() + interval '1 day' where filename = '0142_incentive_category_a_safeguards.sql'`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/the most recently applied file is 0142_incentive_category_a_safeguards.sql/);
    });
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = '0119_collection_closures.sql'`);
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_filler.sql', '2025-01-01')`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/0144 needs 0119_collection_closures.sql recorded first/);
    });
    await scratch(async (x) => {
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_extra.sql', '2025-01-01')`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/the ledger has 157 rows; expected 156/);
    });
    // The same count, 0143 last, every dependency there — but one file swapped for one the repository doesn't have.
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = $1`, [BEFORE_0144[10]]);
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0010_unexpected.sql', '2025-01-01')`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/the ledger's 156 file names are not exactly the pinned set .* a migration is missing or unexpected/);
    });
  });
  it("refused when 0144 — or any part of it — is already there, or the constraints were changed by hand: the state would be ambiguous", async () => {
    await scratch(async (x) => {
      await x.query(`insert into public.__schema_applied (filename) values ($1)`, [S44.files.migration]);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/0144 \(or a later file\) is already recorded/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table collection_closures alter column final_outstanding drop not null`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/0144's objects already \(partly\) exist — the state is ambiguous: collection_closures is not exactly as before 0144 \(it is neither — changed by hand, or the migration in part; sha256 [0-9a-f]{64}, pinned before [0-9a-f]{64}\) — found \{"table":"collection_closures"/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table collection_closures drop constraint collection_closures_close_reason_check; alter table collection_closures add constraint collection_closures_close_reason_check check (close_reason in ('outstanding_zero', 'collection_done'))`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/not exactly as before 0144/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table collection_closures drop constraint collection_closures_reopen_reason_check`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/not exactly as before 0144/);
    });
    await scratch(async (x) => {
      await x.exec(`drop index collection_closures_one_open_uq`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/collection_closures is not exactly as before 0144 \(it is neither/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table collection_closures alter column final_outstanding type numeric(18,2)`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/collection_closures is not exactly as before 0144/);
    });
    await scratch(async (x) => {
      await x.exec(text().migration); // 0144's DDL with no ledger row
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/collection_closures is not exactly as before 0144 \(it is exactly as after 0144;/);
    });
  });
  it("refused when the table count, RLS, a needed column or the pinned server version differs", async () => {
    await scratch(async (x) => {
      await x.exec(`create table public.stray (id int); alter table public.stray enable row level security`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(new RegExp(`expected ${base} public tables, found ${base + 1}`));
    });
    await scratch(async (x) => {
      await x.exec(`alter table collection_master_companies disable row level security`);
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/1 public table\(s\) without RLS/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table collection_closures rename column close_source_key to source_key`);
      // The whole-table pin refuses first; with that state pinned as "before", the needed-column check still names it.
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/collection_closures is not exactly as before 0144/);
      const S = { ...S44, alters: { ...A, before: R.sha256(await R.tableListing(A, x)) } };
      await expect(R.preApply(S, x, E44())).rejects.toThrow(/collection_closures.close_source_key is missing/);
    });
    const [v] = await x0().query<{ vn: number }>(`select current_setting('server_version_num')::int vn`);
    await expect(R.preApply(S44, x0(), { ...E44(), serverVersionNum: v!.vn + 1 })).rejects.toThrow(new RegExp(`this runner is pinned to server_version_num ${v!.vn + 1}`));
    await expect(R.preApply(S44, x0(), { ...E44(), serverVersionNum: v!.vn })).resolves.toMatchObject({ tables: { n: base } });
  });
  it("refused — nothing repaired — when an existing row would break 0144's rules (possible only if 0119's checks were bypassed)", async () => {
    await scratch(async (x) => {
      await x.exec(`alter table collection_closures drop constraint collection_closures_zero_check`);
      await x.query(`insert into collection_closures (company_id, close_reason, close_source_key, final_outstanding) values ($1, 'outstanding_zero', 'test', 5)`, [co["Delta Stores"]]);
      await x.exec(`alter table collection_closures add constraint collection_closures_zero_check check ("close_reason" <> 'outstanding_zero' OR "final_outstanding" = 0) not valid`);
      // The real spec refuses earlier: a NOT VALID constraint isn't 0119's.
      await expect(R.preApply(S44, x, E44())).rejects.toThrow(/not exactly as before 0144/);
      // With that state pinned as "before", the existing-row check itself refuses.
      const S = { ...S44, alters: { ...A, before: R.sha256(await R.tableListing(A, x)) } };
      await expect(R.preApply(S, x, E44())).rejects.toThrow(/1 of 4 existing collection_closures row\(s\) break 0144's rules .* refused; nothing is repaired/);
      expect((await x.query<{ n: number }>(`select count(*)::int n from collection_closures where final_outstanding = 5`))[0]!.n).toBe(1);
    });
  });
  it("a connection that declares no savepoint is refused before anything runs — there is no fallback", async () => {
    await expect(inTx((x) => R.applyIn(S44, { query: x.query, exec: x.exec }, text().migration, E44()))).rejects.toThrow(/no savepoint of its own .* no fallback/);
    expect((await R.present(S44, x0())).altered).toBe("as before");
    expect((await R.ledger(x0())).files.length).toBe(156);
  });
  it("an unexpected error inside the transaction leaves nothing behind: the constraints as before, no ledger row; data and catalogue as they were", async () => {
    await expect(inTx((x) => R.applyIn(S44, x, `${text().migration}\nSELECT 1/0;`, E44()))).rejects.toThrow(/division by zero/);
    expect(R.sha256(await R.tableListing(A, x0()))).toBe(A.before);
    expect((await R.ledger(x0())).files.length).toBe(156);
    expect(await R.catalogue(S44, x0())).toBe(original);
    expect(await R.dataFingerprints(S44, x0())).toEqual(originalData);
    expect(await closures()).toEqual(originalClosures);
  });
});

describe("the apply refuses — nothing committed — anything beyond 0144's own change", () => {
  const plus = (extra: string) => `${text().migration}
${extra}`;
  const refused = async (sql: string, why: RegExp) => {
    await expect(inTx((x) => R.applyIn(S44, x, sql, E44()))).rejects.toThrow(why);
    expect((await R.present(S44, x0())).altered).toBe("as before");
    expect((await R.ledger(x0())).files.length).toBe(156);
  };
  it("every table's data is compared — collection_closures's included: a written row is refused", async () => {
    expect(Object.keys(originalData)).toContain("collection_closures");
    await refused(plus(`UPDATE "collection_closures" SET "as_of_date" = '2026-01-01';`), /existing data changed in: collection_closures$/);
  });
  it("another constraint, or another column, of the same table changed: refused (only the three constraints and final_outstanding are 0144's)", async () => {
    await refused(plus(`ALTER TABLE "collection_closures" DROP CONSTRAINT "collection_closures_source_key_check"; ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_source_key_check" CHECK (length("close_source_key") > 0);`), /an object outside 0144 changed/);
    await refused(plus(`ALTER TABLE "collection_closures" ALTER COLUMN "close_source_key" DROP NOT NULL;`), /an object outside 0144 changed/);
    await refused(plus(`CREATE INDEX "collection_closures_extra_idx" ON "collection_closures" ("close_reason");`), /an object outside 0144 changed/);
  });
  it("a replaced object not exactly as pinned — a weaker rule, or the column's type changed — is refused", async () => {
    const weaker = text().migration.replace(`"final_outstanding" IS NOT NULL AND `, "");
    expect(weaker).not.toBe(text().migration);
    await refused(weaker, /0144's objects differ from the pinned listing/);
    await refused(plus(`ALTER TABLE "collection_closures" ALTER COLUMN "final_outstanding" TYPE numeric(18,2);`), /0144's objects differ from the pinned listing/);
  });
  it("a write the new rules must accept but refuse stops the apply (an accept probe)", async () => {
    const S: R.Spec = { ...S44, probes: [{ name: "x", sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding) values ((select id from public.collection_master_companies order by id limit 1), 'nope', 'runner-probe', 0)`, accept: true }] };
    await expect(inTx((x) => R.applyIn(S, x, text().migration, E44()))).rejects.toThrow(/0144 rule "x" refused what it must accept: .*collection_closures_close_reason_check/);
    expect((await R.present(S44, x0())).altered).toBe("as before");
  });
});

describe("0144 through the runner", () => {
  it("applied once: every safeguard probed, the ledger row in the same transaction; exactly as pinned; every table's data — collection_closures's included — and every other object unchanged", async () => {
    const pre = quiet();
    expect(await readFlow(session(), "PREFLIGHT", async (x) => `ok ${(await R.preApply(S44, x, E44())).ledger.length}`, pre)).toEqual({ outcome: "ok", exitCode: 0 });
    const log = quiet();
    const r = await writeFlow(session(), { id: "0144", action: "apply" }, async (x) => `ledger ${(await R.applyIn(S44, x, text().migration, E44())).ledger}`, (x) => R.verifyApplied(S44, x, E44()), log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(log.lines.join(" | ")).toMatch(/in-transaction checks OK: ledger 157 \| COMMITTED/);
    expect(log.lines.filter((l) => l.startsWith("OK  "))).toEqual([
      "OK   PostgreSQL 17+",
      "OK   ledger: 157 rows, 0144 recorded once and last, every other file exactly the pinned set",
      "OK   0144's objects exactly as pinned, with RLS and no REST access",
      `OK   ${base} public tables, all with RLS`,
      "OK   rollback still possible (no Collection Done / Payment Done closure(s) or 'listed_in_upload' reopening(s) in collection_closures)",
    ]);
    expect(R.sha256(await R.listing(S44, x0()))).toBe(S44.canon);
    // What that pinned listing is, in words: nothing of its own but the replaced constraints and column.
    const L = JSON.parse(await R.listing(S44, x0())) as { alt: { cols: Record<string, unknown>[]; cons: { conname: string; def: string; v: boolean }[] } } & Record<string, unknown[]>;
    expect([L.cols, L.cons, L.idx, L.trig, L.fns, L.sec]).toEqual([[], [], [], [], [], []]);
    expect(L.alt.cols).toEqual([{ c: "final_outstanding", type: "numeric(16,2)", nn: false, d: "" }]);
    expect(R.sha256(await R.tableListing(A, x0()))).toBe(A.after);
    expect(L.alt.cons.map((c) => `${c.conname} ${c.def} validated: ${c.v}`)).toEqual([
      "collection_closures_close_reason_check CHECK ((close_reason = ANY (ARRAY['outstanding_zero'::text, 'collection_done'::text]))) validated: true",
      "collection_closures_reopen_reason_check CHECK (((reopen_reason IS NULL) OR (reopen_reason = ANY (ARRAY['outstanding_positive'::text, 'listed_in_upload'::text])))) validated: true",
      "collection_closures_zero_check CHECK ((((close_reason = 'outstanding_zero'::text) AND (final_outstanding IS NOT NULL) AND (final_outstanding = (0)::numeric)) OR ((close_reason = 'collection_done'::text) AND (final_outstanding IS NULL)))) validated: true",
    ]);
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([157, S44.files.migration, S44.files.migration]);
    expect((await R.tableCount(x0())).n).toBe(base);
    expect(await R.catalogue(S44, x0())).toBe(original);
    expect(await R.dataFingerprints(S44, x0())).toEqual(originalData);
    expect(await closures()).toEqual(originalClosures); // every episode — open and reopened — exactly as it was
    expect(await R.data(S44, x0())).toBeNull(); // the probes left nothing behind
    expect(await appDetects()).toBe(true); // the deployed app now sees 0144 and turns Collection Done / Payment Done on
    expect(await R.present(S44, x0())).toEqual({ tables: [], fns: [], triggers: [], altered: "as after" });
  });
  it("the confirmed workflow is now storable: a Collection Done closure records who and no outstanding; a reopening by a non-zero figure stays 'outstanding_positive'", async () => {
    await scratch(async (x) => {
      await x.query(`insert into collection_closures (company_id, close_reason, close_source_key, final_outstanding, closed_by_id) values ($1, 'collection_done', 'collection-tracker-done', null, $2)`, [co["Delta Stores"], emp]);
      await x.query(`update collection_closures set reopened_at = now(), reopen_reason = 'outstanding_positive', reopen_source_ref = 'snap-3' where company_id = $1 and reopened_at is null`, [co["Alpha Traders"]]);
      expect(await x.query(`select close_reason, final_outstanding, closed_by_id = $1 who from collection_closures where company_id = $2`, [emp, co["Delta Stores"]])).toEqual([{ close_reason: "collection_done", final_outstanding: null, who: true }]);
    });
  });
  it("the existing-row check says exactly what the new constraints say, value by value", async () => {
    const reasons = ["outstanding_zero", "collection_done", "manual"];
    const finals = [null, "0", "5"];
    const reopens = [null, "outstanding_positive", "listed_in_upload", "manual"];
    const single = A.violations.sql.replace("from public.collection_closures", "from (select $1::text close_reason, $2::numeric final_outstanding, $3::text reopen_reason) t");
    expect(single).not.toBe(A.violations.sql);
    const seen: string[] = [];
    await scratch(async (x) => {
      for (const cr of reasons)
        for (const fo of finals)
          for (const rr of reopens) {
            const accepted = await R.inRolledBackSavepoint(x, (t) => t.query(`insert into collection_closures (company_id, close_reason, close_source_key, final_outstanding, reopened_at, reopen_reason) values ($1, $2, 'grid', $3::numeric, case when $4::text is null then null else now() end, $4)`, [co["Delta Stores"], cr, fo, rr]));
            if (!accepted.ok) expect((accepted.error as Error).message).toMatch(/violates check constraint/);
            const [v] = await x.query<{ n: number }>(single, [cr, fo, rr]);
            expect([cr, fo, rr, v!.n === 0]).toEqual([cr, fo, rr, accepted.ok]);
            if (accepted.ok) seen.push(`${cr}/${fo}/${rr}`);
          }
    });
    expect(seen).toEqual([
      "outstanding_zero/0/null",
      "outstanding_zero/0/outstanding_positive",
      "outstanding_zero/0/listed_in_upload",
      "collection_done/null/null",
      "collection_done/null/outstanding_positive",
      "collection_done/null/listed_in_upload",
    ]);
  });
  it("never twice: the preflight and the apply both refuse once 0144 is recorded", async () => {
    await expect(R.preApply(S44, x0(), E44())).rejects.toThrow(/0144 \(or a later file\) is already recorded/);
    await expect(inTx((x) => R.applyIn(S44, x, text().migration, E44()))).rejects.toThrow(/already recorded/);
    expect((await R.ledger(x0())).files.filter((f) => f === S44.files.migration)).toHaveLength(1);
  });
});

describe("after 0144: Collection Done episodes are history", () => {
  it("rollback refused once a Collection Done / Payment Done closure exists — by the runner and by the rollback SQL itself; the episode stays", async () => {
    await scratch(async (x) => {
      await x.query(`insert into collection_closures (company_id, close_reason, close_source_key, final_outstanding, closed_by_id) values ($1, 'collection_done', 'collection-commitments-payment-done', null, $2)`, [co["Delta Stores"], emp]);
      await expect(R.preRollback(S44, x, E44())).rejects.toThrow(/rollback refused: 1 Collection Done \/ Payment Done closure\(s\) or 'listed_in_upload' reopening\(s\) in collection_closures \(they are history\)/);
      const refused = await R.inRolledBackSavepoint(x, (t) => t.exec(text().rollback));
      expect(refused).toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/0144 rollback refused: Collection Done \/ Payment Done closures or "listed_in_upload" reopenings exist \(they are history\)\. Nothing was changed\./) }) });
      expect((await x.query<{ n: number }>(`select count(*)::int n from collection_closures where close_reason = 'collection_done'`))[0]!.n).toBe(1);
      const v = await R.verifyApplied(S44, x, E44());
      expect(v.filter((k) => !k.ok).map((k) => k.check)).toEqual([expect.stringMatching(/^rollback still possible .*: 1 Collection Done/)]);
    });
  });
  it("rollback refused once a 'listed_in_upload' reopening exists (the app writes none, but the rule allows one)", async () => {
    await scratch(async (x) => {
      await x.query(`update collection_closures set reopened_at = now(), reopen_reason = 'listed_in_upload' where company_id = $1 and reopened_at is null`, [co["Gamma Agencies"]]);
      await expect(R.preRollback(S44, x, E44())).rejects.toThrow(/rollback refused: 1 Collection Done/);
    });
  });
  it("a rollback that leaves any part of 0144 behind is refused — nothing committed", async () => {
    const partial = text().rollback.replace(`ALTER TABLE "collection_closures" ALTER COLUMN "final_outstanding" SET NOT NULL;`, "");
    expect(partial).not.toBe(text().rollback);
    await expect(inTx((x) => R.rollbackIn(S44, x, partial, E44()))).rejects.toThrow(/0144's objects remain: collection_closures is not exactly as before 0144 \(it is neither/);
    expect((await R.present(S44, x0())).altered).toBe("as after");
    expect((await R.ledger(x0())).files.length).toBe(157);
  });
  it("rollback before use, through the runner: back to EXACTLY the state after 0143 — then applied again, exactly as pinned", async () => {
    await expect(inTx((x) => R.preRollback(S44, x, E44()))).resolves.toMatchObject({ ledger: expect.any(Array) });
    const log = quiet();
    const r = await writeFlow(session(), { id: "0144", action: "rollback" }, async (x) => `tables ${(await R.rollbackIn(S44, x, text().rollback, E44())).tables}`, (x) => R.verifyRolledBack(S44, x, E44()), log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(log.lines.filter((l) => l.startsWith("OK  "))).toHaveLength(3);
    expect(await R.present(S44, x0())).toEqual({ tables: [], fns: [], triggers: [], altered: "as before" });
    const L = JSON.parse(await R.alteredListing(A, x0())) as { cons: { conname: string; def: string }[] };
    expect(Object.fromEntries(L.cons.map((c) => [c.conname, c.def]))).toEqual(PRODUCTION_0119);
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([156, S44.predecessor, S44.predecessor]);
    expect((await R.tableCount(x0())).n).toBe(base);
    expect(await R.catalogue(S44, x0())).toBe(original);
    expect(await R.dataFingerprints(S44, x0())).toEqual(originalData);
    expect(await closures()).toEqual(originalClosures);
    expect(await appDetects()).toBe(false);
    await inTx((x) => R.applyIn(S44, x, text().migration, E44()));
    expect(R.sha256(await R.listing(S44, x0()))).toBe(S44.canon);
    expect(await closures()).toEqual(originalClosures);
  });
});
