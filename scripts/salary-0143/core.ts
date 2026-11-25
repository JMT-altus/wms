import type { Expect, Spec } from "../incentive-runner/addonly";

/**
 * Migration 0143 (salary slip template versions) — its pinned runner's specification, run by the shared add-only engine
 * (scripts/incentive-runner/addonly.ts) and command line (cli.ts): the production fingerprint on a Supabase host, the
 * hash typed twice, postgres.js's own savepoints required before anything runs, ONE transaction with the ledger row,
 * a separate read-only verification.
 *
 * Adds: the table salary_slip_templates (each save of the template is a new numbered version, kept as saved), its
 * function salary_slip_templates_keep and that function's trigger on the NEW table. No trigger on an existing table;
 * changes no existing row, column, constraint or function — no salary figure (they stay in salary_runs).
 * Depends on employees (created_by_id → employees.id, ON DELETE SET NULL) and the salary runs a slip is drawn from. In
 * the sequence it follows 0142.
 */
export const SPEC: Spec = {
  id: "0143",
  files: { migration: "0143_salary_slip_templates.sql", rollback: "0143_salary_slip_templates.rollback.sql" },
  pins: { migration: "262049dcf4daee4bda40195f7ae0f8c57f08649624410dcd9dc901bedec1a49a", rollback: "622969a4a7bb781ec68f35f68ef59486fb1c4ca06599ad4db7de35362100708b" },
  predecessor: "0142_incentive_category_a_safeguards.sql",
  requiredFiles: ["0000_harsh_thena.sql", "0062_salary.sql", "0140_incentive_category_b_invoice_reviews.sql", "0141_incentive_carry_writeoffs.sql", "0142_incentive_category_a_safeguards.sql"],
  newTables: ["salary_slip_templates"],
  newFns: ["salary_slip_templates_keep"],
  newTriggersOnExisting: [],
  requiredTables: ["employees", "salary_runs"],
  requiredColumns: ["employees.id", "salary_runs.created_at"],
  requiredFns: [],
  /** Creating the foreign key takes a share lock on employees anyway; taking EXCLUSIVE first makes any wait — or the
   *  5 s lock timeout — happen before a single check or statement, never halfway. Reads continue. */
  lockTables: ["employees"],
  /** sha256 of listing() of 0143's own objects, taken on PGlite (PostgreSQL 17) — not yet compared with real PostgreSQL. */
  canon: "5cc383c8a60bd4dcb41c5cb01dfbb180a26ef35599e481196d30a98684d96af5",
  probes: [
    {
      name: "a saved version can't be changed",
      sql: `do $$ declare v uuid; begin insert into public.salary_slip_templates (version_no, settings, created_by_name) values (1, '{}'::jsonb, 'runner probe') returning id into v; update public.salary_slip_templates set applies_to_earlier = true where id = v; end $$`,
      refusal: /kept as they were saved/,
    },
    {
      name: "a saved version can't be deleted",
      sql: `do $$ declare v uuid; begin insert into public.salary_slip_templates (version_no, settings, created_by_name) values (1, '{}'::jsonb, 'runner probe') returning id into v; delete from public.salary_slip_templates where id = v; end $$`,
      refusal: /kept as they were saved/,
    },
    {
      name: "a version number is used once",
      sql: `insert into public.salary_slip_templates (version_no, settings, created_by_name) values (1, '{}'::jsonb, 'runner probe'), (1, '{}'::jsonb, 'runner probe')`,
      refusal: /salary_slip_templates_version_no_unique/,
    },
    {
      name: "version numbers start at 1",
      sql: `insert into public.salary_slip_templates (version_no, settings, created_by_name) values (0, '{}'::jsonb, 'runner probe')`,
      refusal: /salary_slip_templates_version_check/,
    },
  ],
};

/** Production after 0140–0142 were applied through their runners (2026-11-25): ledger 155, 174 public tables. */
export const PRODUCTION: Expect = { ledger: { before: 155, after: 156 }, tables: { before: 174, after: 175 }, role: true };
