import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The pinned runners of 0140, 0141 and 0142 (scripts/incentive-runner/{addonly,flow}.ts and each migration's core.ts),
// proven on an in-memory PGlite database at the state production will have after 0139 IF 0138 and 0139 are applied
// through their runners: 0131–0139's own SQL, testimonials as 0068 created it, the ledger holding every repository
// migration file up to 0139 (152 rows — production's 150 after 0137 + 2), RLS on every table, REST roles present.
// PGlite is ONE connection and its own catalogue rendering: this proves the LOGIC (order, counts, pins, probes,
// rollback refusal, data preservation, the uncertain-commit path), NEVER real-PostgreSQL behaviour or that the pinned
// listings match production's. No connection, no .env, no shared or production database; the command line is never run.
// Its safeguard probes run in PGlite's written-out savepoints (./_plain-savepoints) — a kind the production runner refuses.
import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import { plainStatementSavepoints } from "./_plain-savepoints";
import * as R from "@/scripts/incentive-runner/addonly";
import { approvalProblem, readFlow, writeFlow, type Log, type Session } from "@/scripts/incentive-runner/flow";
import * as c40 from "@/scripts/incentive-0140/core";
import * as c41 from "@/scripts/incentive-0141/core";
import * as c42 from "@/scripts/incentive-0142/core";

type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
const S40 = c40.SPEC, S41 = c41.SPEC, S42 = c42.SPEC;
const RAW = (dir: string, f: string) => readFileSync(resolve(__dirname, `../../db/${dir}/${f}`));
const LF = (dir: string, f: string) => R.canonicalBytes(RAW(dir, f)).toString("utf8");
const text = (s: R.Spec) => ({ migration: R.pinned(s.files.migration, RAW("migrations", s.files.migration), s.pins.migration), rollback: R.pinned(s.files.rollback, RAW("rollback", s.files.rollback), s.pins.rollback) });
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
/** A fixture's expectations: production's ledger counts (the fixture's ledger is built to match), its own table count. */
let base = 0;
const E40 = (): R.Expect => ({ ledger: c40.PRODUCTION.ledger, tables: { before: base, after: base + 1 }, role: false });
const E41 = (): R.Expect => ({ ledger: c41.PRODUCTION.ledger, tables: { before: base + 1, after: base + 2 }, role: false });
const E42 = (): R.Expect => ({ ledger: c42.PRODUCTION.ledger, tables: { before: base + 2, after: base + 4 }, role: false });
const FILES = readdirSync(resolve(__dirname, "../../db/migrations")).filter((f) => f.endsWith(".sql")).sort();
let original = ""; // the catalogue outside 0140–0142 before any of them
let originalData: Record<string, string> = {};
const quiet = (): Log & { lines: string[] } => {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(`ERR ${l}`) };
};
/** A session over PGlite; `commitFails`: the transaction commits, then the client is told it failed (outcome unknown). */
const session = (o: { commitFails?: boolean; bodyFails?: boolean } = {}): Session => ({
  begin: async (kind, fn) => {
    const r = await inTx(async (x) => {
      const out = await fn(x);
      if (o.bodyFails && kind === "write") throw new Error("simulated failure inside the transaction");
      return out;
    });
    if (o.commitFails && kind === "write") throw new Error("connection lost during COMMIT");
    return r;
  },
  end: async () => {},
});

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, fieldPermissionGrants: schema.fieldPermissionGrants,
    customerMasters: schema.customerMasters, vendorMasters: schema.vendorMasters, tallyImportBatches: schema.tallyImportBatches, tallyDocuments: schema.tallyDocuments, salesOrderPreclosures: schema.salesOrderPreclosures,
    products: schema.products, productCategories: schema.productCategories,
    customers: schema.customers, salesOrders: schema.salesOrders, invoices: schema.invoices, receipts: schema.receipts,
    leadBatches: schema.leadBatches, leadConversions: schema.leadConversions, clientMeetings: schema.clientMeetings,
    incentiveSchemes: schema.incentiveSchemes, ruleVersions: schema.ruleVersions, incentivePeriods: schema.incentivePeriods, incentiveLedger: schema.incentiveLedger, payoutRuns: schema.payoutRuns, incentiveAudit: schema.incentiveAudit,
  });
  pg = made.pg;
  const t68 = LF("migrations", "0068_incentive_spine.sql");
  await pg.exec(t68.slice(t68.indexOf("CREATE TABLE IF NOT EXISTS testimonials ("), t68.indexOf("\n", t68.indexOf("CREATE INDEX IF NOT EXISTS testimonials_emp_period_idx"))));
  await pg.exec(`create role anon nologin; create role authenticated nologin; alter default privileges in schema public grant all on tables to anon, authenticated;`);
  for (const f of FILES.filter((f) => f >= "0131" && f <= S40.predecessor)) await pg.exec(LF("migrations", f));
  // The ledger: every repository file up to 0139, recorded in order (applied_at increasing), as the runners leave it.
  await pg.exec(`create table public.__schema_applied (filename text primary key, applied_at timestamptz not null default now())`);
  for (const [i, f] of FILES.filter((f) => f <= S40.predecessor).entries()) await pg.query(`insert into public.__schema_applied (filename, applied_at) values ($1, timestamptz '2026-01-01 00:00:00+00' + make_interval(secs => $2))`, [f, i]);
  await pg.exec(`do $$ declare r record; begin for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop execute format('alter table public.%I enable row level security', r.relname); end loop; end $$;`);
  // Existing data that every step must leave exactly as it is.
  const emp = (await pg.query<{ id: string }>(`insert into employees (name, email, role) values ('Asha', 'asha@example.test', 'both') returning id`)).rows[0]!.id;
  const cust = (await pg.query<{ id: string }>(`insert into customer_masters (name, sales_rep_id, credit_period_days) values ('Cust A', $1, 30) returning id`, [emp])).rows[0]!.id;
  const batch = (await pg.query<{ id: string }>(`insert into tally_import_batches (category, file_name, file_hash) values ('sales-invoices', 'f.xlsx', 'h') returning id`)).rows[0]!.id;
  await pg.query(`insert into tally_documents (identity, document_type, document_no, document_no_key, document_date, financial_year, party_name, party_key, customer_master_id, total_paise, import_batch_id, source_row) values ('sales-invoices|INV 1', 'sales-invoices', 'INV 1', 'inv 1', '2026-04-05', '2026-27', 'Cust A', 'cust a', $1, 100000, $2, 1)`, [cust, batch]);
  base = (await R.tableCount(x0())).n;
  original = await R.catalogue(S42, x0());
  originalData = await R.dataFingerprints(S42, x0());
}, 300_000);
afterAll(async () => {
  await pg?.close();
});

describe("pins, files and the expected sequence", () => {
  it("each pin is its file's canonical (LF) bytes; a CRLF checkout matches; another file or one changed byte is refused", () => {
    for (const s of [S40, S41, S42]) {
      expect(R.sha256(R.canonicalBytes(RAW("migrations", s.files.migration)))).toBe(s.pins.migration);
      expect(R.sha256(R.canonicalBytes(RAW("rollback", s.files.rollback)))).toBe(s.pins.rollback);
      const crlf = Buffer.from(LF("migrations", s.files.migration).replace(/\n/g, "\r\n"), "utf8");
      expect(R.pinned(s.files.migration, crlf, s.pins.migration)).toBe(LF("migrations", s.files.migration));
      const changed = Buffer.from(LF("migrations", s.files.migration).replace("Category", "Kategory"), "utf8");
      expect(() => R.pinned(s.files.migration, changed, s.pins.migration)).toThrow(/is not the pinned/);
    }
    // Hash mismatch / wrong file: 0141's bytes under 0140's name and pin are refused.
    expect(() => R.pinned(S40.files.migration, RAW("migrations", S41.files.migration), S40.pins.migration)).toThrow(/is not the pinned/);
    // Transaction control inside a migration text is refused before anything runs.
    const withCommit = Buffer.from(`${LF("migrations", S40.files.migration)}\nCOMMIT;\n`, "utf8");
    expect(() => R.pinned(S40.files.migration, withCommit, R.sha256(R.canonicalBytes(withCommit)))).toThrow(/must not contain its own transaction control/);
  });
  it("the exact sequence: 0139 → 0140 → 0141 → 0142, each one file, counts following on (production 152 → 155, 170 → 174 tables)", () => {
    expect([S40.predecessor, S41.predecessor, S42.predecessor]).toEqual(["0139_incentive_category_f_identity.sql", S40.files.migration, S41.files.migration]);
    expect([c40.PRODUCTION, c41.PRODUCTION, c42.PRODUCTION].map((p) => [p.ledger.before, p.ledger.after, p.tables.before, p.tables.after, p.role])).toEqual([[152, 153, 170, 171, true], [153, 154, 171, 172, true], [154, 155, 172, 174, true]]);
    // Production's 152 rows after 0139 = every repository file up to 0139 (150 after 0137 was recorded the same way).
    expect(FILES.filter((f) => f <= S40.predecessor).length).toBe(c40.PRODUCTION.ledger.before);
    expect(FILES.filter((f) => f <= "0137_z").length).toBe(150);
    for (const s of [S40, S41, S42]) {
      expect(FILES).toContain(s.files.migration);
      expect(s.requiredFiles.every((f) => FILES.includes(f))).toBe(true);
      expect(s.requiredFiles).toContain(s.predecessor);
    }
    expect(S42.requiredFiles).toEqual(expect.arrayContaining(["0131_incentive_rule_config.sql", "0132_incentive_category_a_calculation.sql", "0133_incentive_category_a_inputs_approvals.sql", "0138_incentive_category_f_testimonials.sql", "0139_incentive_category_f_identity.sql", S40.files.migration, S41.files.migration]));
    expect(S40.requiredFiles).toEqual(expect.arrayContaining(["0133_incentive_category_a_inputs_approvals.sql", "0134_incentive_category_b.sql"]));
    expect(S41.requiredFiles).toContain("0136_incentive_category_c_review.sql");
  });
  it("the production target is only production's exact fingerprint on a Supabase host", () => {
    expect(() => R.assertProduction("postgres://postgres:secret@localhost:5432/postgres")).toThrow(/is not production/);
    expect(() => R.assertProduction("postgres://postgres:secret@db.example.supabase.co:5432/postgres")).toThrow(/is not production/);
    expect(() => R.assertProduction("not a url")).toThrow();
  });
});

describe("order: nothing runs out of turn (ledger at 0139, 152 rows)", () => {
  it("0142 before 0138–0141 is refused, and so is 0141 before 0140; 0140 is accepted", async () => {
    await expect(R.preApply(S42, x0(), E42())).rejects.toThrow(/the ledger has 152 rows; expected 154/);
    await expect(R.preApply(S41, x0(), E41())).rejects.toThrow(/the ledger has 152 rows; expected 153/);
    await expect(R.preApply(S40, x0(), E40())).resolves.toMatchObject({ tables: { n: base } });
  });
  it("0142 refused even with the right count, when 0141 isn't the last file (0140 and 0141 skipped)", async () => {
    await scratch(async (x) => {
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0139_zz_filler_a.sql', now()), ('0139_zz_filler_b.sql', now() + interval '1 second')`);
      await expect(R.preApply(S42, x, E42())).rejects.toThrow(/last file is 0139_zz_filler_b.sql; 0141_incentive_carry_writeoffs.sql must be last/);
    });
  });
  it("a missing predecessor, a wrongly named predecessor, a missing dependency, or a predecessor that isn't the most recent are refused", async () => {
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = $1`, [S40.predecessor]);
      await x.query(`insert into public.__schema_applied (filename) values ('0000_filler.sql')`);
      await expect(R.preApply(S40, x, E40())).rejects.toThrow(/last file is 0138_incentive_category_f_testimonials.sql; 0139_incentive_category_f_identity.sql must be last/);
    });
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = $1`, [S40.predecessor]);
      await x.query(`insert into public.__schema_applied (filename) values ('0139_incentive_category_f_identity_v2.sql')`);
      await expect(R.preApply(S40, x, E40())).rejects.toThrow(/last file is 0139_incentive_category_f_identity_v2.sql/);
    });
    await scratch(async (x) => {
      await x.query(`delete from public.__schema_applied where filename = '0134_incentive_category_b.sql'`);
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_filler.sql', '2025-01-01')`);
      await expect(R.preApply(S40, x, E40())).rejects.toThrow(/0140 needs 0134_incentive_category_b.sql recorded first/);
    });
    await scratch(async (x) => {
      await x.query(`update public.__schema_applied set applied_at = now() + interval '1 day' where filename = '0137_incentive_category_f_reviews.sql'`);
      await expect(R.preApply(S40, x, E40())).rejects.toThrow(/the most recently applied file is 0137_incentive_category_f_reviews.sql/);
    });
  });
  it("a wrong ledger count, a wrong table count, a table without RLS, or a missing baseline column are refused", async () => {
    await scratch(async (x) => {
      await x.query(`insert into public.__schema_applied (filename, applied_at) values ('0000_extra.sql', '2025-01-01')`);
      await expect(R.preApply(S40, x, E40())).rejects.toThrow(/the ledger has 153 rows; expected 152/);
    });
    await expect(R.preApply(S40, x0(), { ...E40(), tables: { before: base + 1, after: base + 2 } })).rejects.toThrow(new RegExp(`expected ${base + 1} public tables, found ${base}`));
    await scratch(async (x) => {
      await x.exec(`create table public.stray (id int)`);
      await expect(R.preApply(S40, x, { ...E40(), tables: { before: base + 1, after: base + 2 } })).rejects.toThrow(/1 public table\(s\) without RLS/);
    });
    await scratch(async (x) => {
      await x.exec(`alter table incentive_f_decisions rename column evidence_fingerprint to evidence_fp_renamed`);
      await expect(R.preApply(S40, x, E40())).rejects.toThrow(/incentive_f_decisions.evidence_fingerprint is missing/);
    });
  });
  it("a server older than PostgreSQL 17 is refused (the runners set transaction_timeout)", async () => {
    const old: R.Exec = { query: async <T>(t: string, p?: unknown[]) => (/server_version_num/.test(t) ? ([{ vn: 160004, v: "16.4" }] as T[]) : x0().query<T>(t, p)), exec: (t) => x0().exec(t) };
    await expect(R.preApply(S40, old, E40())).rejects.toThrow(/PostgreSQL 16.4: version 17 or later is needed/);
    expect(await R.serverProblem(x0())).toBeNull(); // PGlite reports PostgreSQL 17
  });
  it("the counts after a migration must follow from those before it", async () => {
    await expect(inTx((x) => R.applyIn(S40, x, text(S40).migration, { ...E40(), tables: { before: base, after: base + 2 } }))).rejects.toThrow(/don't follow/);
  });
  it("a connection that declares no savepoint is refused before anything runs — there is no fallback", async () => {
    await expect(inTx((x) => R.applyIn(S40, { query: x.query, exec: x.exec }, text(S40).migration, E40()))).rejects.toThrow(/no savepoint of its own .* no fallback/);
    expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect((await R.ledger(x0())).files.length).toBe(152);
    expect(await R.catalogue(S42, x0())).toBe(original);
  });
});

describe("0140 (Category B invoice reviews)", () => {
  it("a failure inside the transaction leaves nothing behind (partial transaction failure)", async () => {
    await expect(inTx((x) => R.applyIn(S40, x, `${text(S40).migration}\nSELECT 1/0;`, E40()))).rejects.toThrow(/division by zero/);
    expect(await R.present(S40, x0())).toEqual({ tables: [], fns: [], triggers: [] });
    expect((await R.ledger(x0())).files.length).toBe(152);
    expect(await R.catalogue(S42, x0())).toBe(original);
  });
  it("uncertain commit outcome: the runner says UNKNOWN, runs nothing more, and the read-only preflight and verify then tell what happened", async () => {
    const log = quiet();
    let verified = false;
    const r = await writeFlow(session({ commitFails: true }), { id: "0140", action: "apply" }, async (x) => {
      const out = await R.applyIn(S40, x, text(S40).migration, E40());
      return `ledger ${out.ledger}`;
    }, async () => {
      verified = true;
      return [];
    }, log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "unknown", exitCode: 1 });
    expect(verified).toBe(false); // never silently continues
    expect(log.lines.join("\n")).toMatch(/OUTCOME UNKNOWN — the COMMIT itself failed \(connection lost during COMMIT\)\. Do not retry: run preflight.ts \(it refuses if 0140 is present\) and verify.ts/);
    // Here the commit did happen: the preflight refuses (it's recorded) and the verification passes.
    const pre = quiet();
    expect(await readFlow(session(), "PREFLIGHT", async (x) => `ok ${(await R.preApply(S40, x, E40())).ledger.length}`, pre)).toEqual({ outcome: "failed", exitCode: 1 });
    expect(pre.lines.join()).toMatch(/0140 \(or a later file\) is already recorded/);
    const v = quiet();
    expect(await readFlow(session(), "VERIFICATION", (x) => R.verifyApplied(S40, x, E40()), v)).toEqual({ outcome: "ok", exitCode: 0 });
    expect(v.lines.every((l) => l.startsWith("OK  "))).toBe(true);
  });
  it("applied once only: a second application is refused before anything runs", async () => {
    await expect(R.preApply(S40, x0(), E40())).rejects.toThrow(/0140 \(or a later file\) is already recorded/);
    await expect(inTx((x) => R.applyIn(S40, x, text(S40).migration, E40()))).rejects.toThrow(/already recorded/);
  });
  it("its safeguard works: a decision must name a Forms sales invoice, is retire-only; existing data is untouched", async () => {
    await scratch(async (x) => {
      // A customer's id is no Forms sales invoice.
      const cust = (await x.query<{ id: string }>(`select id from customer_masters limit 1`))[0]!.id;
      await expect(x.query(`insert into incentive_calc_b_invoice_reviews (invoice_document_id, decision, reason, created_by_name) values ($1, 'not-category-b', 'x', 'x')`, [cust])).rejects.toThrow(/recorded on a Forms sales invoice/);
    });
    await scratch(async (x) => {
      const inv = (await x.query<{ id: string }>(`select id from tally_documents where document_no = 'INV 1'`))[0]!.id;
      const [d] = await x.query<{ id: string }>(`insert into incentive_calc_b_invoice_reviews (invoice_document_id, decision, reason, created_by_name) values ($1, 'not-category-b', 'Freight-only invoice', 'x') returning id`, [inv]);
      await expect(x.query(`update incentive_calc_b_invoice_reviews set reason = 'changed' where id = $1`, [d!.id])).rejects.toThrow(/never changes; retire it/);
    });
    const now = await R.dataFingerprints(S42, x0());
    expect(Object.fromEntries(Object.entries(now).filter(([k]) => k in originalData))).toEqual(originalData);
  });
  it("rollback refused once a decision exists (by the runner and by the SQL itself)", async () => {
    await scratch(async (x) => {
      await x.exec(`set local session_replication_role = replica`); // bypasses the triggers and keys, only in this scratch transaction
      await x.query(`insert into incentive_calc_b_invoice_reviews (invoice_document_id, decision, reason, created_by_name) values (gen_random_uuid(), 'not-category-b', 'used', 'x')`);
      await x.exec(`set local session_replication_role = origin`);
      await expect(R.preRollback(S40, x, E40())).rejects.toThrow(/rollback refused: 1 row\(s\) in incentive_calc_b_invoice_reviews/);
      await expect(x.exec(text(S40).rollback)).rejects.toThrow(/0140 rollback refused/);
    });
  });
  it("rollback before use restores the exact prior state; then it is applied again", async () => {
    await inTx((x) => R.rollbackIn(S40, x, text(S40).rollback, E40()));
    expect((await R.verifyRolledBack(S40, x0(), E40())).every((c) => c.ok)).toBe(true);
    expect(await R.catalogue(S42, x0())).toBe(original);
    await inTx((x) => R.applyIn(S40, x, text(S40).migration, E40()));
    expect((await R.verifyApplied(S40, x0(), E40())).every((c) => c.ok)).toBe(true);
  });
});

describe("0141 (two-person carry write-off)", () => {
  it("0142 is still refused (ledger 153: 0141 missing); 0141 applies through the flow and verifies", async () => {
    await expect(R.preApply(S42, x0(), E42())).rejects.toThrow(/the ledger has 153 rows; expected 154/);
    const log = quiet();
    const r = await writeFlow(session(), { id: "0141", action: "apply" }, async (x) => `ledger ${(await R.applyIn(S41, x, text(S41).migration, E41())).ledger}`, (x) => R.verifyApplied(S41, x, E41()), log);
    expect(r, log.lines.join(" | ")).toEqual({ outcome: "ok", exitCode: 0 });
    expect(log.lines).toContain("COMMITTED");
    expect(log.lines).toContain("in-transaction checks OK: ledger 154");
  });
  it("its safeguards: a write-off names a held balance; a 'written-off' carry entry needs an approval; never a second application", async () => {
    await scratch(async (x) => {
      await expect(x.query(`insert into incentive_calc_carry_writeoffs (kind, lot_id, employee_name, amount_paise, reason, created_by_name) values ('request', gen_random_uuid(), 'x', 1, 'x', 'x')`)).rejects.toThrow(/names a held balance/);
    });
    expect((await x0().query<{ d: string }>(`select pg_get_triggerdef(oid) d from pg_trigger where tgname = 'incentive_calc_carry_writeoff_approved'`))[0]!.d).toMatch(/CREATE CONSTRAINT TRIGGER incentive_calc_carry_writeoff_approved AFTER INSERT ON public\.incentive_calc_carry DEFERRABLE INITIALLY DEFERRED/);
    await expect(R.preApply(S41, x0(), E41())).rejects.toThrow(/0141 \(or a later file\) is already recorded/);
  });
  it("rollback refused once a request exists; refused while it isn't the last step; before use it restores 0140's state exactly", async () => {
    await scratch(async (x) => {
      await x.exec(`set local session_replication_role = replica`);
      await x.query(`insert into incentive_calc_carry_writeoffs (kind, lot_id, employee_name, amount_paise, reason, created_by_name) values ('request', gen_random_uuid(), 'x', 1, 'used', 'x')`);
      await x.exec(`set local session_replication_role = origin`);
      await expect(R.preRollback(S41, x, E41())).rejects.toThrow(/rollback refused: 1 row\(s\) in incentive_calc_carry_writeoffs/);
      await expect(x.exec(text(S41).rollback)).rejects.toThrow(/0141 rollback refused/);
    });
    await expect(R.preRollback(S40, x0(), E40())).rejects.toThrow(/the ledger must end with 0140/); // 0141 follows it
    const before41 = await R.catalogue(S41, x0());
    await inTx((x) => R.rollbackIn(S41, x, text(S41).rollback, E41()));
    expect((await R.verifyRolledBack(S41, x0(), E41())).every((c) => c.ok)).toBe(true);
    expect(await R.catalogue(S41, x0())).toBe(before41);
    await inTx((x) => R.applyIn(S41, x, text(S41).migration, E41()));
  });
});

describe("0142 (Category A safeguards) — last, and only last", () => {
  it("now accepted (154 rows, 0141 last); applied with every safeguard probed; verified; never twice", async () => {
    await expect(R.preApply(S42, x0(), E42())).resolves.toMatchObject({ ledger: expect.any(Array) });
    const out = await inTx((x) => R.applyIn(S42, x, text(S42).migration, E42()));
    expect(out).toMatchObject({ ledger: 155, tables: base + 4 });
    expect((await R.verifyApplied(S42, x0(), E42())).every((c) => c.ok)).toBe(true);
    await expect(R.preApply(S42, x0(), E42())).rejects.toThrow(/0142 \(or a later file\) is already recorded/);
    const now = await R.dataFingerprints(S42, x0());
    expect(Object.fromEntries(Object.entries(now).filter(([k]) => k in originalData))).toEqual(originalData);
  });
  it("a probe the database accepted, or refused for another reason, fails the apply", async () => {
    await scratch(async (x) => {
      await expect(R.probe({ ...S42, probes: [{ name: "accepted", sql: "select 1", refusal: /x/ }] }, x)).rejects.toThrow(/did NOT refuse what it must/);
      await expect(R.probe({ ...S42, probes: [{ name: "other reason", sql: "select 1/0", refusal: /recorded active/ }] }, x)).rejects.toThrow(/refused for another reason: division by zero/);
      await R.probe(S42, x); // the real probes: both refused as they must, nothing left behind
      expect(await R.data(S42, x)).toBeNull();
    });
  });
  it("rollback refused once used; only in reverse order; then 0142, 0141, 0140 roll back to the exact original state", async () => {
    await scratch(async (x) => {
      await x.exec(`set local session_replication_role = replica`);
      await x.query(`insert into incentive_calc_a_reviews (document_id, hold_code, decision, reason, created_by_name) values (gen_random_uuid(), 'receipt', 'acknowledged', 'used', 'x')`);
      await x.exec(`set local session_replication_role = origin`);
      await expect(R.preRollback(S42, x, E42())).rejects.toThrow(/rollback refused: 1 row\(s\) in incentive_calc_a_reviews/);
      await expect(x.exec(text(S42).rollback)).rejects.toThrow(/0142 rollback refused/);
    });
    await expect(inTx((x) => R.rollbackIn(S41, x, text(S41).rollback, E41()))).rejects.toThrow(/the ledger must end with 0141/);
    const log = quiet();
    expect(await writeFlow(session(), { id: "0142", action: "rollback" }, async (x) => `tables ${(await R.rollbackIn(S42, x, text(S42).rollback, E42())).tables}`, (x) => R.verifyRolledBack(S42, x, E42()), log)).toEqual({ outcome: "ok", exitCode: 0 });
    await inTx((x) => R.rollbackIn(S41, x, text(S41).rollback, E41()));
    await inTx((x) => R.rollbackIn(S40, x, text(S40).rollback, E40()));
    expect(await R.catalogue(S42, x0())).toBe(original);
    expect(await R.dataFingerprints(S42, x0())).toEqual(originalData);
    expect((await R.ledger(x0())).files.length).toBe(152);
    expect((await R.ledger(x0())).latest).toBe(S40.predecessor);
  });
});

describe("the command line's approvals and outcomes (no connection)", () => {
  const pins = S42.pins;
  const base0 = { id: "0142", fingerprint: R.PRODUCTION_FINGERPRINT, pins };
  it("apply needs --commit and the hash typed twice (argument AND environment); a wrong fingerprint is refused", () => {
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT }, {}, { ...base0, mode: "apply" })).toMatch(/only commits/);
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true, "expect-sha256-0142": pins.migration }, {}, { ...base0, mode: "apply" })).toMatch(/must both equal/);
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true, "expect-sha256-0142": "x" }, { APPROVE_0142: pins.migration }, { ...base0, mode: "apply" })).toMatch(/must both equal/);
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true, "expect-sha256-0142": pins.migration }, { APPROVE_0142: pins.migration }, { ...base0, mode: "apply" })).toBeNull();
    expect(approvalProblem({ "expect-fingerprint": "0000000000", commit: true, "expect-sha256-0142": pins.migration }, { APPROVE_0142: pins.migration }, { ...base0, mode: "apply" })).toMatch(/--expect-fingerprint must be/);
    // 0141's approval never approves 0142.
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true, "expect-sha256-0142": S41.pins.migration }, { APPROVE_0142: S41.pins.migration }, { ...base0, mode: "apply" })).toMatch(/must both equal/);
  });
  it("rollback needs --check or --commit, and --commit the rollback hash typed twice", () => {
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT }, {}, { ...base0, mode: "rollback" })).toMatch(/choose --check/);
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, check: true }, {}, { ...base0, mode: "rollback" })).toBeNull();
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true, "expect-sha256-rollback": pins.migration }, { APPROVE_0142_ROLLBACK: pins.migration }, { ...base0, mode: "rollback" })).toMatch(/must both equal the pinned rollback/);
    expect(approvalProblem({ "expect-fingerprint": R.PRODUCTION_FINGERPRINT, commit: true, "expect-sha256-rollback": pins.rollback }, { APPROVE_0142_ROLLBACK: pins.rollback }, { ...base0, mode: "rollback" })).toBeNull();
  });
  it("a failure before the commit: ABORTED, nothing committed, no verification; a failed verification after it: reported, exit 1", async () => {
    const a = quiet();
    let verified = false;
    // The body itself fails (a precondition, a refused probe…): the transaction rolls back, nothing is committed.
    const failing = async () => {
      throw new Error("simulated failure inside the transaction");
    };
    expect(await writeFlow(session(), { id: "0142", action: "apply" }, failing, async () => ((verified = true), []), a)).toEqual({ outcome: "aborted", exitCode: 1 });
    expect(verified).toBe(false);
    expect(a.lines.join()).toMatch(/ABORTED \(nothing committed\): simulated failure inside the transaction/);
    // A failure AFTER the body finished (as when the COMMIT itself fails) is never reported as "nothing committed".
    const u = quiet();
    expect(await writeFlow(session({ bodyFails: true }), { id: "0142", action: "apply" }, async () => "body", async () => ((verified = true), []), u)).toEqual({ outcome: "unknown", exitCode: 1 });
    expect(verified).toBe(false);
    const v = quiet();
    expect(await writeFlow(session(), { id: "0142", action: "apply" }, async () => "body", async () => [{ check: "x", ok: false }], v)).toEqual({ outcome: "verify-failed", exitCode: 1 });
    expect(v.lines.join()).toMatch(/POST-COMMIT VERIFICATION FAILED — 0142 is committed/);
    const t = quiet();
    expect(await writeFlow(session(), { id: "0142", action: "apply" }, async () => "body", async () => {
      throw new Error("read failed");
    }, t)).toEqual({ outcome: "committed-unverified", exitCode: 1 });
    expect(t.lines.join()).toMatch(/0142 IS COMMITTED, but the read-only verification failed to run: read failed — run verify.ts/);
  });
});
