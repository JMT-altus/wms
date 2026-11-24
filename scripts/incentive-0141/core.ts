import type { Expect, Spec } from "../incentive-runner/addonly";

/**
 * Migration 0141 (a two-person write-off of a carried-forward balance) — its pinned runner's specification, run by the
 * shared add-only engine (scripts/incentive-runner/addonly.ts) and command line (cli.ts).
 *
 * Adds: the table incentive_calc_carry_writeoffs (request / approve / refuse, append-only; a second person decides, for
 * exactly the request; never more than remains), its two functions, and one DEFERRABLE constraint trigger on the
 * EXISTING incentive_calc_carry: from 0141 on, a 'written-off' ledger entry is accepted only with an approved
 * write-off naming it. Existing carry rows are never touched (the trigger fires on new inserts only). Changes no existing
 * row, column, constraint or function. Depends on 0136 (the carry-forward ledger). In the sequence it follows 0140 and
 * precedes 0142.
 */
export const SPEC: Spec = {
  id: "0141",
  files: { migration: "0141_incentive_carry_writeoffs.sql", rollback: "0141_incentive_carry_writeoffs.rollback.sql" },
  pins: { migration: "d439a9555dbb7abf763c2818a943b9ba603faf77179bff155a13f2b3cb5b401a", rollback: "66c28c39a3e2d0e4496446dbff95dae77613d4afa3ce3eaaaad8bdeb6c6333d9" },
  predecessor: "0140_incentive_category_b_invoice_reviews.sql",
  requiredFiles: ["0136_incentive_category_c_review.sql", "0137_incentive_category_f_reviews.sql", "0138_incentive_category_f_testimonials.sql", "0139_incentive_category_f_identity.sql", "0140_incentive_category_b_invoice_reviews.sql"],
  newTables: ["incentive_calc_carry_writeoffs"],
  newFns: ["incentive_calc_carry_writeoffs_check", "incentive_calc_carry_writeoff_approved"],
  newTriggersOnExisting: ["incentive_calc_carry:incentive_calc_carry_writeoff_approved"],
  requiredTables: ["employees", "incentive_calc_periods", "incentive_calc_carry", "incentive_calc_b_invoice_reviews"],
  requiredColumns: ["incentive_calc_carry.lot_id", "incentive_calc_carry.kind", "incentive_calc_carry.amount_paise"],
  requiredFns: ["incentive_calc_append_only", "incentive_calc_carry_check", "incentive_calc_b_invoice_approvals_check"],
  lockTables: ["incentive_calc_periods", "incentive_calc_carry"],
  /** sha256 of listing() of 0141's own objects, taken on PGlite (PostgreSQL 17) — never yet compared with real PostgreSQL. */
  canon: "9ebe73670555fdd58d4d1ffc6f37dc38d29557696ae0f8f0da0058e36a4f175d",
  probes: [
    {
      name: "a write-off names a held balance",
      sql: `insert into public.incentive_calc_carry_writeoffs (kind, lot_id, employee_name, amount_paise, reason, created_by_name) values ('request', gen_random_uuid(), 'runner probe', 1, 'runner probe', 'runner probe')`,
      refusal: /names a held balance/,
    },
  ],
};

/** Production, conditional on 0138, 0139 and 0140 applied through their runners. */
export const PRODUCTION: Expect = { ledger: { before: 153, after: 154 }, tables: { before: 171, after: 172 }, role: true };
