import type { Expect, Spec } from "../incentive-runner/addonly";

/**
 * Migration 0144 (Collection Done / Payment Done → Collection Logs) — its pinned runner's specification, run by the
 * shared engine (scripts/incentive-runner/addonly.ts, a constraint-change migration: Spec.alters) and command line
 * (cli.ts): the production fingerprint and port on a Supabase host, the hash typed twice, postgres.js's own savepoints
 * required before anything runs, ONE transaction with the ledger row, a separate read-only verification.
 *
 * Replaces three CHECK constraints of the EXISTING table collection_closures (0119) and relaxes one NOT NULL:
 *   close_reason      'outstanding_zero' (the ₹0 rule) or 'collection_done' (Collection Done / Payment Done);
 *   final_outstanding exactly 0 for 'outstanding_zero', NULL for 'collection_done' (nullable only for it);
 *   reopen_reason     'outstanding_positive' (what the app writes: a newly confirmed upload's Debit or Credit is not
 *                     zero) or 'listed_in_upload' (a compatibility value the app never writes — its check that 0144 is
 *                     applied looks for both new values; it is NOT a reopening rule).
 * Nothing else: no table, column, index, trigger, function or grant is added or removed, no other column or constraint
 * changes, and no row is written. collection_closures's WHOLE definition is pinned before (as 0119 left it) and after;
 * every table's data — this one's included — must be identical before and after; every existing row must already
 * satisfy the new rules. In the sequence it follows 0143 (its content needs only 0119).
 */
export const SPEC: Spec = {
  id: "0144",
  files: { migration: "0144_collection_done_closures.sql", rollback: "0144_collection_done_closures.rollback.sql" },
  pins: { migration: "46f551e4ccc2b1fd3517288768c17bb8083bc5445fe10c1e3d74b0647fd69362", rollback: "c2682b9a12b2bc1556da02a60470454f9abfe2bccb35b6b28a5a942d34690b59" },
  predecessor: "0143_salary_slip_templates.sql",
  requiredFiles: ["0119_collection_closures.sql", "0140_incentive_category_b_invoice_reviews.sql", "0141_incentive_carry_writeoffs.sql", "0142_incentive_category_a_safeguards.sql", "0143_salary_slip_templates.sql"],
  newTables: [],
  newFns: [],
  newTriggersOnExisting: [],
  requiredTables: ["collection_closures", "collection_master_companies"],
  requiredColumns: ["collection_closures.company_id", "collection_closures.close_reason", "collection_closures.close_source_key", "collection_closures.final_outstanding", "collection_closures.closed_at", "collection_closures.reopened_at", "collection_closures.reopen_reason"],
  requiredFns: [],
  /** ALTER TABLE … ADD CONSTRAINT needs ACCESS EXCLUSIVE on collection_closures, so it is taken FIRST, holding nothing
   *  else: any wait — or the 5 s lock timeout, which aborts with nothing done — happens before a single check or
   *  statement, and no lock is upgraded later (EXCLUSIVE first would deadlock with a confirmed upload that read the
   *  table and then waits to write it). Collection pages that read the table wait for the transaction (seconds — the
   *  preflight reports how long its comparison takes); nothing can write it between the checks and the DDL. */
  lockTables: ["collection_closures"],
  lockMode: "ACCESS EXCLUSIVE",
  /** sha256 of listing() AFTER 0144 (only `alt`: the replaced objects), taken on PGlite (PostgreSQL 17). */
  canon: "b3ce147dbf627bc3a4e7e29239061ea75896339209d56b19768ade5e0b1e4d40",
  probes: [
    {
      name: "a closure's reason is the ₹0 rule or Collection Done — nothing else",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding) values (gen_random_uuid(), 'runner_probe', 'runner-probe', 0)`,
      refusal: /violates check constraint "collection_closures_close_reason_check"/,
    },
    {
      name: "a ₹0 closure records exactly 0",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding) values (gen_random_uuid(), 'outstanding_zero', 'runner-probe', 1)`,
      refusal: /violates check constraint "collection_closures_zero_check"/,
    },
    {
      name: "a ₹0 closure can't leave its outstanding out",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding) values (gen_random_uuid(), 'outstanding_zero', 'runner-probe', null)`,
      refusal: /violates check constraint "collection_closures_zero_check"/,
    },
    {
      name: "a Collection Done closure records no outstanding",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding) values (gen_random_uuid(), 'collection_done', 'runner-probe', 0)`,
      refusal: /violates check constraint "collection_closures_zero_check"/,
    },
    {
      name: "a reopening's reason is one of the two allowed",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding, reopened_at, reopen_reason) values (gen_random_uuid(), 'outstanding_zero', 'runner-probe', 0, now(), 'runner_probe')`,
      refusal: /violates check constraint "collection_closures_reopen_reason_check"/,
    },
    // The new rules, proven by behaviour (still rolled back): a Collection Done closure with no outstanding, reopened by a
    // non-zero figure — and the compatibility reopen reason. Reopened rows, so no company's open episode is involved; a
    // real company (the FK is checked inside the savepoint) — none at all would refuse, and the apply would abort.
    {
      name: "a Collection Done closure records no outstanding, and a non-zero figure reopens it",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding, reopened_at, reopen_reason) values ((select id from public.collection_master_companies order by id limit 1), 'collection_done', 'runner-probe', null, now(), 'outstanding_positive')`,
      accept: true,
    },
    {
      name: "'listed_in_upload' is accepted (the compatibility value the app's 0144 check looks for)",
      sql: `insert into public.collection_closures (company_id, close_reason, close_source_key, final_outstanding, reopened_at, reopen_reason) values ((select id from public.collection_master_companies order by id limit 1), 'outstanding_zero', 'runner-probe', 0, now(), 'listed_in_upload')`,
      accept: true,
    },
  ],
  alters: {
    table: "collection_closures",
    constraints: ["collection_closures_close_reason_check", "collection_closures_reopen_reason_check", "collection_closures_zero_check"],
    columns: ["final_outstanding"],
    /** sha256 of tableListing() — the whole table — as 0119 left it, taken on PGlite (its three replaced constraints as
     *  production's read only on 2026-12-09); the preflight compares it with production's. */
    before: "478ee902be193332ff70ae9f8b0f10bb3f2ad48c4da074628ec1d553e88a9f83",
    /** sha256 of tableListing() after 0144, taken on PGlite. */
    after: "d0cd3210cb06fa420896b41a2015d81c48265edda1ac9ebb65bd1348d9535a01",
    usage: {
      sql: `select count(*)::int n from public.collection_closures where close_reason = 'collection_done' or reopen_reason = 'listed_in_upload'`,
      what: "Collection Done / Payment Done closure(s) or 'listed_in_upload' reopening(s) in collection_closures",
    },
    violations: {
      sql: `select count(*)::int total, count(*) filter (where not coalesce(
          close_reason in ('outstanding_zero', 'collection_done')
          and ((close_reason = 'outstanding_zero' and final_outstanding is not null and final_outstanding = 0)
            or (close_reason = 'collection_done' and final_outstanding is null))
          and (reopen_reason is null or reopen_reason in ('outstanding_positive', 'listed_in_upload')),
        false))::int n from public.collection_closures`,
      what: "close_reason, final_outstanding and reopen_reason as 0144 allows them",
    },
  },
};

/**
 * Production after 0143 was applied through its runner (2026-11-25 13:16 UTC) and as checked read only on 2026-12-09:
 * ledger 156 — exactly the repository's 156 migration files before 0144 (`names`, ledgerNames), 0143 last — 175 public
 * tables (0144 adds none), PostgreSQL 17.6, the Supabase transaction pooler's port 6543.
 */
export const PRODUCTION: Expect = {
  ledger: { before: 156, after: 157, names: "4f3a7b83cf2d974b0569ac9f0abf913d63d7ff07bc93f452c0a7cb1948a81f67" },
  tables: { before: 175, after: 175 },
  role: true,
  serverVersionNum: 170006,
  port: "6543",
};
