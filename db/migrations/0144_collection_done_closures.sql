-- 0144 Collection Done / Payment Done → Collection Logs, and reopening when a confirmed upload lists a company again.
--
-- NOT APPLIED. Prepared only. Never through `pnpm db:migrate`. Apply it — after its own approval — as this one file,
-- in one transaction, with the role the app connects as. Its rollback is
-- db/rollback/0144_collection_done_closures.rollback.sql (run only after a separate approval).
--
-- ORDER: needs 0119 (collection_closures). Its content touches nothing else, so it is independent of 0120–0143; but
-- production's ledger is applied strictly in file order, so there it comes after 0143.
--
-- WHAT. Widens three CHECK constraints of collection_closures and relaxes one NOT NULL. No table, column, index or row
-- is added, changed or removed, and every existing row already satisfies the new rules:
--   - close_reason may also be 'collection_done': a person marked the company Collection Done (Collection Tracker) or
--     Payment Done (Commitments). closed_by_id and closed_at say who and when; close_source_key says where.
--   - final_outstanding may be NULL, and only for 'collection_done': outstanding is never worked out from Debit and
--     Credit, so a person's decision records none. An 'outstanding_zero' closure must still record exactly 0.
--   - reopen_reason may also be 'listed_in_upload': a newly confirmed Bulk Upload listed the company again, whatever
--     its figures. 'outstanding_positive' stays valid for the episodes already reopened that way.
--
-- Until this is applied the app keeps today's rules: Collection Done and Payment Done say this migration is pending
-- and write nothing, and a confirmed upload moves companies by the ₹0 rule only.
--
-- Safe to re-run.

ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_close_reason_check";
ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_close_reason_check"
  CHECK ("close_reason" IN ('outstanding_zero', 'collection_done'));

ALTER TABLE "collection_closures" ALTER COLUMN "final_outstanding" DROP NOT NULL;

-- A ₹0 closure records exactly zero (no tolerance); a Collection Done closure records no outstanding at all.
ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_zero_check";
ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_zero_check"
  CHECK (
    ("close_reason" = 'outstanding_zero' AND "final_outstanding" IS NOT NULL AND "final_outstanding" = 0)
    OR ("close_reason" = 'collection_done' AND "final_outstanding" IS NULL)
  );

ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_reopen_reason_check";
ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_reopen_reason_check"
  CHECK ("reopen_reason" IS NULL OR "reopen_reason" IN ('outstanding_positive', 'listed_in_upload'));
