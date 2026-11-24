import type { Expect, Spec } from "../incentive-runner/addonly";

/**
 * Migration 0142 (Category A: acknowledgments of held items, two-person negative balances, database safeguards) — its
 * pinned runner's specification, run by the shared add-only engine (scripts/incentive-runner/addonly.ts) and command
 * line (cli.ts).
 *
 * CORRECTED (2026-11-21): it is applied LAST of 0138–0142 and refuses anything else. 0141 must be the last and the most
 * recently applied ledger file, with exactly 154 rows (production: 150 after 0137, + 0138, 0139, 0140, 0141) and 172
 * tables; 0131–0133 and 0138–0141 must be recorded, and the schema those left must be present (their tables, columns and
 * functions). Applied before 0138–0141 it is refused — so it can never block their runners, which each demand to be
 * next in the ledger.
 *
 * Adds two tables (incentive_calc_a_reviews, incentive_calc_negative_decisions), their functions, and Category A-only
 * triggers on the EXISTING incentive_calc_adjustments (a write-off or salary recovery needs an approval, at commit),
 * incentive_calc_approvals (no calculator, locker, payee, input recorder or acknowledger approves) and
 * incentive_calc_payouts (dated on or after release, never in the future, never by an approver; at commit, total =
 * lines = approved results + adjustments). No column is added to an existing table. Changes no existing row.
 */
export const SPEC: Spec = {
  id: "0142",
  files: { migration: "0142_incentive_category_a_safeguards.sql", rollback: "0142_incentive_category_a_safeguards.rollback.sql" },
  pins: { migration: "e68e6c36e3bb03b2fe1bcb0df4d9c59f3c4e10eaf299f8c01589fb78127addc4", rollback: "60c6a8a83bbeba4f7367dd4d7dbc36413e91314715ba793539fefa28b64396c8" },
  predecessor: "0141_incentive_carry_writeoffs.sql",
  requiredFiles: [
    "0131_incentive_rule_config.sql",
    "0132_incentive_category_a_calculation.sql",
    "0133_incentive_category_a_inputs_approvals.sql",
    "0138_incentive_category_f_testimonials.sql",
    "0139_incentive_category_f_identity.sql",
    "0140_incentive_category_b_invoice_reviews.sql",
    "0141_incentive_carry_writeoffs.sql",
  ],
  newTables: ["incentive_calc_a_reviews", "incentive_calc_negative_decisions"],
  newFns: ["incentive_calc_a_reviews_check", "incentive_calc_negative_decisions_check", "incentive_calc_a_negative_approved", "incentive_calc_a_approvals_check", "incentive_calc_a_payouts_check", "incentive_calc_a_payout_reconciled"],
  newTriggersOnExisting: ["incentive_calc_adjustments:incentive_calc_a_negative_approved", "incentive_calc_approvals:incentive_calc_a_approvals_insert", "incentive_calc_payouts:incentive_calc_a_payouts_insert", "incentive_calc_payouts:incentive_calc_a_payout_reconciled"],
  requiredTables: [
    "tally_documents", "employees", "incentive_calc_periods", "incentive_calc_runs", "incentive_calc_results", "incentive_calc_adjustments", "incentive_calc_approvals", "incentive_calc_payouts", "incentive_calc_payout_lines",
    "incentive_calc_attributions", "incentive_calc_rep_history", "incentive_calc_receipt_events", "incentive_f_decisions", "incentive_calc_b_invoice_reviews", "incentive_calc_carry_writeoffs",
  ],
  requiredColumns: ["incentive_f_submissions.claimed_kind", "incentive_f_decisions.evidence_fingerprint", "incentive_calc_runs.computed_by_id", "incentive_calc_periods.locked_by_id", "incentive_calc_periods.release_on"],
  requiredFns: ["incentive_calc_input_guard", "incentive_calc_append_only", "incentive_calc_b_invoice_approvals_check", "incentive_calc_carry_writeoff_approved"],
  lockTables: ["incentive_calc_periods", "incentive_calc_approvals", "incentive_calc_payouts", "incentive_calc_payout_lines", "incentive_calc_adjustments"],
  /** sha256 of listing() of 0142's own objects, taken on PGlite (PostgreSQL 17) — never yet compared with real PostgreSQL. */
  canon: "a15df5ee191ec739494d53e678cc874fefc819dd0b2880a123c5e8d6cb734dbd",
  probes: [
    {
      name: "an acknowledgment is recorded active",
      sql: `insert into public.incentive_calc_a_reviews (document_id, hold_code, decision, reason, created_by_name, retired_at, retired_reason) values (gen_random_uuid(), 'receipt', 'acknowledged', 'runner probe', 'runner probe', now(), 'runner probe')`,
      refusal: /recorded active and retired later/,
    },
    {
      name: "a negative-balance decision is of an open Category A month's calculation",
      sql: `insert into public.incentive_calc_negative_decisions (kind, period_id, run_id, employee_name, outcome, amount_paise, reason, created_by_name) values ('request', gen_random_uuid(), gen_random_uuid(), 'runner probe', 'write-off', 1, 'runner probe', 'runner probe')`,
      refusal: /of an open Category A month's adopted calculation/,
    },
  ],
};

/** Production, conditional on 0138, 0139, 0140 and 0141 applied through their runners, in that order. */
export const PRODUCTION: Expect = { ledger: { before: 154, after: 155 }, tables: { before: 172, after: 174 }, role: true };
