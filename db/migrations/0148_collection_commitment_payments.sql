-- 0148 Collection commitment payments — money received against a commitment, one row per receipt.
--
-- NOT APPLIED. Prepared for review. Never through `pnpm db:migrate` (it would also apply every other pending file);
-- apply this one file, after approval, in one transaction, with the role the app connects as. Needs 0112, 0114 and
-- "employees"; a payment that completes a commitment also needs 0119 + 0144 (the move to Collection Logs).
-- Rollback: db/rollback/0148_collection_commitment_payments.rollback.sql.
--
-- WHAT. One NEW table. No existing table, column, constraint or row is changed.
--   - Append-only: the app never updates or deletes a payment. The commitment's own amount is never changed; total
--     received and remaining are summed from these rows, never stored.
--   - request_token makes a retried or double-clicked save one row.
--   - source / source_ref are for a later Tally Receipt Entry import: today every row is 'manual' with no reference;
--     an imported receipt carries 'tally_receipt' and its voucher reference, which can be recorded only once.
--
-- Access follows 0114: RLS on with no policies, no privileges for the Supabase REST roles. Safe to re-run.

CREATE TABLE IF NOT EXISTS "collection_commitment_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "commitment_id" uuid NOT NULL REFERENCES "collection_commitments"("id") ON DELETE RESTRICT,
  "company_id" uuid NOT NULL REFERENCES "collection_master_companies"("id") ON DELETE RESTRICT,
  "amount" numeric(14, 2) NOT NULL,
  "collection_person" text,
  "source" text NOT NULL DEFAULT 'manual',
  "source_ref" text,
  "request_token" uuid NOT NULL DEFAULT gen_random_uuid(),
  "recorded_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "collection_commitment_payments_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "collection_commitment_payments_source_check" CHECK ("source" IN ('manual', 'tally_receipt'))
);

CREATE INDEX IF NOT EXISTS "collection_commitment_payments_commitment_idx"
  ON "collection_commitment_payments" ("commitment_id", "recorded_at");
CREATE INDEX IF NOT EXISTS "collection_commitment_payments_company_idx"
  ON "collection_commitment_payments" ("company_id", "recorded_at");
CREATE UNIQUE INDEX IF NOT EXISTS "collection_commitment_payments_token_uq"
  ON "collection_commitment_payments" ("request_token");
CREATE UNIQUE INDEX IF NOT EXISTS "collection_commitment_payments_source_ref_uq"
  ON "collection_commitment_payments" ("source", "source_ref") WHERE "source_ref" IS NOT NULL;

ALTER TABLE "collection_commitment_payments" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.collection_commitment_payments FROM %I', r);
    END IF;
  END LOOP;
END
$$;
