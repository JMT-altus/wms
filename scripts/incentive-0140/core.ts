import type { Expect, Spec } from "../incentive-runner/addonly";

/**
 * Migration 0140 (Category B: a review decision on an invoice with no Sales Order) — its pinned runner's specification,
 * run by the shared add-only engine (scripts/incentive-runner/addonly.ts) and command line (cli.ts).
 *
 * Adds: the table incentive_calc_b_invoice_reviews (retire-only, 0133's input guard; the decision must name a Forms sales
 * invoice), its two functions, and one trigger on the EXISTING incentive_calc_approvals (whoever decided an invoice review
 * of a Category B month never approves or rejects it). Changes no existing row, column, constraint or function.
 * Depends on 0133 (input guard, approvals) and 0134 (Category B). In the sequence it follows 0139 and precedes 0141.
 */
export const SPEC: Spec = {
  id: "0140",
  files: { migration: "0140_incentive_category_b_invoice_reviews.sql", rollback: "0140_incentive_category_b_invoice_reviews.rollback.sql" },
  pins: { migration: "b1719271a91fd5973770be114712304711107981032b539e3c73d417689b01e3", rollback: "28eb4d8044f853e446295f52c95fbc7472f53a5de71272ebf87536e2544974a6" },
  predecessor: "0139_incentive_category_f_identity.sql",
  requiredFiles: ["0133_incentive_category_a_inputs_approvals.sql", "0134_incentive_category_b.sql", "0137_incentive_category_f_reviews.sql", "0138_incentive_category_f_testimonials.sql", "0139_incentive_category_f_identity.sql"],
  newTables: ["incentive_calc_b_invoice_reviews"],
  newFns: ["incentive_calc_b_invoice_reviews_check", "incentive_calc_b_invoice_approvals_check"],
  newTriggersOnExisting: ["incentive_calc_approvals:incentive_calc_b_invoice_approvals_insert"],
  requiredTables: ["tally_documents", "employees", "incentive_calc_periods", "incentive_calc_runs", "incentive_calc_approvals", "incentive_calc_b_qualifications", "incentive_calc_b_overrides"],
  requiredColumns: ["incentive_calc_periods.category_code", "incentive_f_submissions.claimed_kind", "incentive_f_decisions.evidence_fingerprint"],
  requiredFns: ["incentive_calc_input_guard"],
  lockTables: ["incentive_calc_periods", "incentive_calc_approvals"],
  /** sha256 of listing() of 0140's own objects, taken on PGlite (PostgreSQL 17) — never yet compared with real PostgreSQL. */
  canon: "36896f00e3c36f05e4eb208f2d9332bf08645bd665ede6b53e1ab494988a3869",
  probes: [
    {
      name: "a decision names a Forms sales invoice",
      sql: `insert into public.incentive_calc_b_invoice_reviews (invoice_document_id, decision, reason, created_by_name) values (gen_random_uuid(), 'not-category-b', 'runner probe', 'runner probe')`,
      refusal: /recorded on a Forms sales invoice/,
    },
  ],
};

/** Production, conditional on 0138 and 0139 applied through their runners (ledger 150 after 0137, then 151, 152). */
export const PRODUCTION: Expect = { ledger: { before: 152, after: 153 }, tables: { before: 170, after: 171 }, role: true };
