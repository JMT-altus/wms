import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The pinned runner of 0143 (salary slip templates: scripts/salary-0143 on the shared add-only engine,
// scripts/incentive-runner/{addonly,flow}.ts), proven on an in-memory PGlite database at production's state after 0142:
// the ledger holding every repository migration file up to 0142 (155 rows, as production's), employees and their
// salary runs, RLS on every table, the REST roles present with Supabase's default grants. PGlite proves the LOGIC (pins,
// order, dependencies, the exact listing, the probes, rollback refusal, data preservation) — never real-PostgreSQL
// behaviour: tests/integration/salary-0143-runner.pg.test.ts does that on an approved throwaway server. Its probes run in
// PGlite's written-out savepoints (./_plain-savepoints), a kind the production runner refuses. No connection, no .env,
// no shared or production database; the command line is never run.
import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import { plainStatementSavepoints } from "./_plain-savepoints";
import * as R from "@/scripts/incentive-runner/addonly";
import { readFlow, writeFlow, type Log, type Session } from "@/scripts/incentive-runner/flow";
import * as c43 from "@/scripts/salary-0143/core";

type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
const S43 = c43.SPEC;
const RAW = (dir: string, f: string) => readFileSync(resolve(__dirname, `../../db/${dir}/${f}`));
const LF = (dir: string, f: string) => R.canonicalBytes(RAW(dir, f)).toString("utf8");
const text = () => ({ migration: R.pinned(S43.files.migration, RAW("migrations", S43.files.migration), S43.pins.migration), rollback: R.pinned(S43.files.rollback, RAW("rollback", S43.files.rollback), S43.pins.rollback) });
const FILES = readdirSync(resolve(__dirname, "../../db/migrations")).filter((f) => f.endsWith(".sql")).sort();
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
/** Production's ledger counts (the fixture's ledger is built to match), the fixture's own table count. */
const E43 = (): R.Expect => ({ ledger: c43.PRODUCTION.ledger, tables: { before: base, after: base + 1 }, role: false });
let original = ""; // the catalogue outside 0143, as after 0142
let originalData: Record<string, string> = {};
let asha = "";
const runs = async () => (await pg.query(`select employee_id, month, gross::text, net_payable::text, created_at from salary_runs order by month, employee_id`)).rows;
let originalRuns: unknown[] = [];

beforeAll(async () => {
  const made = await createTestDb({ employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, fieldPermissionGrants: schema.fieldPermissionGrants, salaryRuns: schema.salaryRuns });
  pg = made.pg;
  // Supabase's default: a new table is granted to the REST roles — 0143 must revoke them itself.
  await pg.exec(`create role anon nologin; create role authenticated nologin; alter default privileges in schema public grant all on tables to anon, authenticated;`);
  // The ledger as production's after 0142: every repository file up to 0142, recorded in order (applied_at increasing).
  await pg.exec(`create table public.__schema_applied (filename text primary key, applied_at timestamptz not null default now())`);
  for (const [i, f] of FILES.filter((f) => f <= S43.predecessor).entries()) await pg.query(`insert into public.__schema_applied (filename, applied_at) values ($1, timestamptz '2026-01-01 00:00:00+00' + make_interval(secs => $2))`, [f, i]);
  await pg.exec(`do $$ declare r record; begin for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop execute format('alter table public.%I enable row level security', r.relname); end loop; end $$;`);
  // Existing data every step must leave exactly as it is: people and their salary runs (the slips' figures).
  asha = (await pg.query<{ id: string }>(`insert into employees (name, email, role) values ('Asha', 'asha@example.test', 'both') returning id`)).rows[0]!.id;
  const ravi = (await pg.query<{ id: string }>(`insert into employees (name, email, role) values ('Ravi', 'ravi@example.test', 'both') returning id`)).rows[0]!.id;
  for (const [emp, month, net] of [[asha, "2026-09", "41000.00"], [asha, "2026-10", "42000.00"], [ravi, "2026-10", "38000.00"]] as const) {
    await pg.query(`insert into salary_runs (employee_id, fy, month, annual_ctc, days_in_month, payable_days, late_deduction_days, gross, pending_balance_in, net_payable) values ($1, '2026-27', $2, 600000, 30, 30, 0, 50000, 0, $3)`, [emp, month, net]);
  }
  base = (await R.tableCount(x0())).n;
  original = await R.catalogue(S43, x0());
  originalData = await R.dataFingerprints(S43, x0());
  originalRuns = await runs();
}, 300_000);
afterAll(async () => {
  await pg?.close();
});

describe("pins, files and the sequence", () => {
  it("each pin is its file's canonical (LF) bytes; a CRLF checkout matches; a changed byte, another migration's text, or transaction control is refused", () => {
    expect(R.sha256(R.canonicalBytes(RAW("migrations", S43.files.migration)))).toBe(S43.pins.migration);
    expect(R.sha256(R.canonicalBytes(RAW("rollback", S43.files.rollback)))).toBe(S43.pins.rollback);
    const crlf = Buffer.from(LF("migrations", S43.files.migration).replace(/\n/g, "\r\n"), "utf8");
    expect(R.pinned(S43.files.migration, crlf, S43.pins.migration)).toBe(LF("migrations", S43.files.migration));
    const changed = Buffer.from(LF("migrations", S43.files.migration).replace("BETWEEN 1 AND 200", "BETWEEN 1 AND 201"), "utf8");
    expect(() => R.pinned(S43.files.migration, changed, S43.pins.migration)).toThrow(/is not the pinned/);
    const rollbackChanged = Buffer.from(LF("rollback", S43.files.rollback).replace("EXISTS (SELECT 1", "EXISTS (SELECT 0"), "utf8");
    expect(() => R.pinned(S43.files.rollback, rollbackChanged, S43.pins.rollback)).toThrow(/is not the pinned/);
    expect(() => R.pinned(S43.files.migration, RAW("migrations", "0142_incentive_category_a_safeguards.sql"), S43.pins.migration)).toThrow(/is not the pinned/);
    const withCommit = Buffer.from(`${LF("migrations", S43.files.migration)}\nCOMMIT;\n`, "utf8");
    expect(() => R.pinned(S43.files.migration, withCommit, R.sha256(R.canonicalBytes(withCommit)))).toThrow(/must not contain its own transaction control/);
  });
  it("the sequence: 0142 → 0143, followed only by the Collection migration 0144, the Customer Master migration 0145 and the Vendor Master migration 0146; production 155 → 156 ledger rows, 174 → 175 tables; every dependency a repository file", () => {
    expect(S43.predecessor).toBe("0142_incentive_category_a_safeguards.sql");
    expect([c43.PRODUCTION.ledger, c43.PRODUCTION.tables, c43.PRODUCTION.role]).toEqual([{ before: 155, after: 156 }, { before: 174, after: 175 }, true]);
    expect(FILES.filter((f) => f <= S43.predecessor).length).toBe(c43.PRODUCTION.ledger.before);
    // 0143 follows 0142 directly; after it come 0144 (Collection Done closures), 0145 (Customer Master import and
    // duplicate flags) and 0146 (Vendor Master), none of which needs 0143.
    expect(FILES[FILES.indexOf(S43.predecessor) + 1]).toBe(S43.files.migration);
    expect(FILES.filter((f) => f > S43.files.migration)).toEqual(["0144_collection_done_closures.sql", "0145_customer_import_duplicates.sql", "0146_vendor_master.sql", "0147_hr_module.sql", "0148_collection_commitment_payments.sql", "0149_product_master_tally.sql"]);
    expect(S43.requiredFiles.every((f) => FILES.includes(f))).toBe(true);
    expect(S43.requiredFiles).toEqual(expect.arrayContaining(["0000_harsh_thena.sql", "0062_salary.sql", S43.predecessor]));
    expect([S43.newTables, S43.newFns, S43.newTriggersOnExisting, S43.lockTables]).toEqual([["salary_slip_templates"], ["salary_slip_templates_keep"], [], ["employees"]]);
  });
});

describe("at production's state after 0142 (155 rows): only 0143 is next, and only with everything it needs", () => {
  it("accepted: 155 rows with 0142 last by name and as the most recently applied; every dependency, table and column present", async () => {
    const pre = await R.preApply(S43, x0(), E43());
    expect([pre.ledger.length, pre.ledger.at(-1), pre.tables.n]).toEqual([155, S43.predecessor, base]);
  });
  it("refused when 0142 isn't last or isn't the most recent, a dependency or a needed column is missing, or the count is off", async () => {
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = $1`, [S43.predecessor]);
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_filler.sql', '2025-01-01')`);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/last file is 0141_incentive_carry_writeoffs.sql; 0142_incentive_category_a_safeguards.sql must be last/);
    });
    await scratch(async (x) => {
      await x.query(`update public.__schema_applied set applied_at = now() + interval '1 day' where filename = '0141_incentive_carry_writeoffs.sql'`);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/the most recently applied file is 0141_incentive_carry_writeoffs.sql/);
    });
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = '0062_salary.sql'`);
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_filler.sql', '2025-01-01')`);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/0143 needs 0062_salary.sql recorded first/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table salary_runs rename column created_at to created_on`);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/salary_runs.created_at is missing/);
    });
    await scratch(async (x) => {
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_extra.sql', '2025-01-01')`);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/the ledger has 156 rows; expected 155/);
    });
  });
  it("refused when 0143 — or a table or function of its name — is already there: the state would be ambiguous", async () => {
    await scratch(async (x) => {
      await x.query(`insert into public.__schema_applied (filename) values ($1)`, [S43.files.migration]);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/0143 \(or a later file\) is already recorded/);
    });
    await scratch(async (x) => {
      await x.exec(`create table public.salary_slip_templates (id int); alter table public.salary_slip_templates enable row level security`);
      await expect(R.preApply(S43, x, { ...E43(), tables: { before: base + 1, after: base + 2 } })).rejects.toThrow(/0143's objects already \(partly\) exist/);
    });
    await scratch(async (x) => {
      await x.exec(`create function public.salary_slip_templates_keep() returns trigger language plpgsql as $$ begin return new; end $$`);
      await expect(R.preApply(S43, x, E43())).rejects.toThrow(/0143's objects already \(partly\) exist/);
    });
  });
  it("a connection that declares no savepoint is refused before anything runs — there is no fallback", async () => {
    await expect(inTx((x) => R.applyIn(S43, { query: x.query, exec: x.exec }, text().migration, E43()))).rejects.toThrow(/no savepoint of its own .* no fallback/);
    expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect((await R.ledger(x0())).files.length).toBe(155);
  });
  it("an unexpected error inside the transaction leaves nothing behind: no table, function or ledger row; data and catalogue as they were", async () => {
    await expect(inTx((x) => R.applyIn(S43, x, `${text().migration}\nSELECT 1/0;`, E43()))).rejects.toThrow(/division by zero/);
    expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect((await R.ledger(x0())).files.length).toBe(155);
    expect(await R.catalogue(S43, x0())).toBe(original);
    expect(await R.dataFingerprints(S43, x0())).toEqual(originalData);
  });
});

describe("0143 through the runner", () => {
  it("applied once: every safeguard probed, the ledger row in the same transaction; exactly as pinned, RLS on, no REST access; every other table's data and object unchanged", async () => {
    const pre = quiet();
    expect(await readFlow(session(), "PREFLIGHT", async (x) => `ok ${(await R.preApply(S43, x, E43())).ledger.length}`, pre)).toEqual({ outcome: "ok", exitCode: 0 });
    const log = quiet();
    const r = await writeFlow(session(), { id: "0143", action: "apply" }, async (x) => `ledger ${(await R.applyIn(S43, x, text().migration, E43())).ledger}`, (x) => R.verifyApplied(S43, x, E43()), log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(log.lines.join(" | ")).toMatch(/in-transaction checks OK: ledger 156 \| COMMITTED/);
    expect(log.lines.filter((l) => l.startsWith("OK  "))).toHaveLength(5); // PostgreSQL 17+, ledger, objects, tables, rollback possible
    expect(R.sha256(await R.listing(S43, x0()))).toBe(S43.canon);
    // What that pinned listing is, in words: every column, constraint, index, trigger, function and security setting.
    const L = JSON.parse(await R.listing(S43, x0())) as Record<string, Record<string, unknown>[]>;
    expect(L.cols!.map((c) => `${c.c} ${c.data_type} ${c.is_nullable} ${c.d}`)).toEqual([
      "id uuid NO gen_random_uuid()",
      "version_no integer NO ",
      "settings jsonb NO ",
      "applies_to_earlier boolean NO false",
      "created_by_id uuid YES ",
      "created_by_name text NO ",
      "created_at timestamp with time zone NO now()",
    ]);
    expect(L.cons!.map((c) => `${c.conname} ${c.contype} ${c.def}`)).toEqual([
      "salary_slip_templates_created_by_id_fkey f FOREIGN KEY (created_by_id) REFERENCES employees(id) ON DELETE SET NULL",
      "salary_slip_templates_name_check c CHECK (((length(btrim(created_by_name)) >= 1) AND (length(btrim(created_by_name)) <= 200)))",
      "salary_slip_templates_pkey p PRIMARY KEY (id)",
      "salary_slip_templates_settings_check c CHECK ((jsonb_typeof(settings) = 'object'::text))",
      "salary_slip_templates_settings_size_check c CHECK ((octet_length((settings)::text) <= 1048576))",
      "salary_slip_templates_version_check c CHECK ((version_no >= 1))",
      "salary_slip_templates_version_no_unique u UNIQUE (version_no)",
    ]);
    expect(L.idx!.map((i) => i.indexname)).toEqual(["salary_slip_templates_pkey", "salary_slip_templates_version_no_unique"]);
    expect(L.trig!.map((t) => `${t.t} ${t.tgname} ${t.e} ${t.def}`)).toEqual(["salary_slip_templates salary_slip_templates_keep O CREATE TRIGGER salary_slip_templates_keep BEFORE DELETE OR UPDATE ON public.salary_slip_templates FOR EACH ROW EXECUTE FUNCTION salary_slip_templates_keep()"]);
    expect(L.fns!.map((f) => `${f.proname}(${f.args}) security definer: ${f.secdef}`)).toEqual(["salary_slip_templates_keep() security definer: false"]);
    expect(L.sec).toEqual([{ relname: "salary_slip_templates", rls: true, f: false, pol: 0 }]);
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([156, S43.files.migration, S43.files.migration]);
    expect((await R.tableCount(x0())).n).toBe(base + 1);
    expect(await R.catalogue(S43, x0())).toBe(original);
    expect(await R.dataFingerprints(S43, x0())).toEqual(originalData);
    expect(await runs()).toEqual(originalRuns); // the salary runs — every slip's figures — exactly as they were
    expect(await R.data(S43, x0())).toBeNull(); // the probes left nothing behind
  });
  it("its table: RLS on and not forced, no policy, no privilege at all for anon or authenticated; the app's own role still reads and writes it", async () => {
    const [sec] = (await pg.query<Record<string, unknown>>(`select c.relrowsecurity rls, c.relforcerowsecurity forced, (select count(*)::int from pg_policy p where p.polrelid = c.oid) policies from pg_class c where c.relname = 'salary_slip_templates' and c.relnamespace = 'public'::regnamespace`)).rows;
    expect(sec).toEqual({ rls: true, forced: false, policies: 0 });
    for (const role of ["anon", "authenticated"]) {
      for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        expect([role, priv, (await pg.query<{ ok: boolean }>(`select has_table_privilege($1, 'public.salary_slip_templates', $2) ok`, [role, priv])).rows[0]!.ok]).toEqual([role, priv, false]);
      }
    }
    await scratch(async (x) => {
      await x.query(`insert into salary_slip_templates (version_no, settings, created_by_id, created_by_name) values (1, '{"title":"t"}', $1, 'Asha')`, [asha]);
      expect(await x.query(`select version_no, created_by_name from salary_slip_templates`)).toEqual([{ version_no: 1, created_by_name: "Asha" }]);
    });
  });
  it("never twice: the preflight and the apply both refuse once 0143 is recorded", async () => {
    await expect(R.preApply(S43, x0(), E43())).rejects.toThrow(/0143 \(or a later file\) is already recorded/);
    await expect(inTx((x) => R.applyIn(S43, x, text().migration, E43()))).rejects.toThrow(/already recorded/);
    expect((await R.ledger(x0())).files.filter((f) => f === S43.files.migration)).toHaveLength(1);
  });
});

describe("after 0143: saved versions are history", () => {
  it("a saved version is kept exactly as saved — no edit, no delete — and its author's removal keeps it and the name", async () => {
    await scratch(async (x) => {
      const temp = (await x.query<{ id: string }>(`insert into employees (name, email, role) values ('Temp', 'temp@example.test', 'both') returning id`))[0]!.id;
      await x.query(`insert into salary_slip_templates (version_no, settings, created_by_id, created_by_name) values (1, '{"title":"v1"}', $1, 'Temp'), (2, '{"title":"v2"}', $1, 'Temp')`, [temp]);
      await x.query(`delete from employees where id = $1`, [temp]);
      expect(await x.query(`select version_no, settings, created_by_id, created_by_name from salary_slip_templates order by version_no`)).toEqual([
        { version_no: 1, settings: { title: "v1" }, created_by_id: null, created_by_name: "Temp" },
        { version_no: 2, settings: { title: "v2" }, created_by_id: null, created_by_name: "Temp" },
      ]);
      await expect(R.inRolledBackSavepoint(x, (t) => t.query(`update salary_slip_templates set settings = '{}' where version_no = 1`))).resolves.toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/kept as they were saved/) }) });
      await expect(R.inRolledBackSavepoint(x, (t) => t.query(`delete from salary_slip_templates where version_no = 2`))).resolves.toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/kept as they were saved/) }) });
      expect((await x.query<{ n: number }>(`select count(*)::int n from salary_slip_templates`))[0]!.n).toBe(2);
    });
  });
  it("rollback refused once a version is saved — by the runner and by the rollback SQL itself; the versions and the salary runs stay", async () => {
    await scratch(async (x) => {
      await x.query(`insert into salary_slip_templates (version_no, settings, created_by_id, created_by_name) values (1, '{"title":"v1"}', $1, 'Asha')`, [asha]);
      await expect(R.preRollback(S43, x, E43())).rejects.toThrow(/rollback refused: 1 row\(s\) in salary_slip_templates/);
      const refused = await R.inRolledBackSavepoint(x, (t) => t.exec(text().rollback));
      expect(refused).toMatchObject({ ok: false, error: expect.objectContaining({ message: expect.stringMatching(/0143 rollback refused: salary slip template versions exist \(they are history\)\. Nothing was changed\./) }) });
      expect(await x.query(`select version_no, created_by_name from salary_slip_templates`)).toEqual([{ version_no: 1, created_by_name: "Asha" }]);
      expect(await R.present(S43, x)).toEqual({ tables: ["salary_slip_templates"], fns: ["salary_slip_templates_keep"], triggers: [] });
    });
    expect(await runs()).toEqual(originalRuns);
  });
  it("rollback before use, through the runner: back to EXACTLY the state after 0142 — then applied again, exactly as pinned", async () => {
    const log = quiet();
    const r = await writeFlow(session(), { id: "0143", action: "rollback" }, async (x) => `tables ${(await R.rollbackIn(S43, x, text().rollback, E43())).tables}`, (x) => R.verifyRolledBack(S43, x, E43()), log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(await R.present(S43, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    const l = await R.ledger(x0());
    expect([l.files.length, l.files.at(-1), l.latest]).toEqual([155, S43.predecessor, S43.predecessor]);
    expect((await R.tableCount(x0())).n).toBe(base);
    expect(await R.catalogue(S43, x0())).toBe(original);
    expect(await R.dataFingerprints(S43, x0())).toEqual(originalData);
    expect(await runs()).toEqual(originalRuns);
    await inTx((x) => R.applyIn(S43, x, text().migration, E43()));
    expect(R.sha256(await R.listing(S43, x0()))).toBe(S43.canon);
  });
});
