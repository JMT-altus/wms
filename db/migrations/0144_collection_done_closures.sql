-- 0144 Collection Done / Payment Done → Collection Logs (constraints of collection_closures only).
--
-- NOT APPLIED. Prepared only. Never through `pnpm db:migrate`. Apply it — after its own approval — only through its
-- pinned runner (scripts/collection-0144: preflight.ts, read only, first), as this one file, in one transaction, with
-- the role the app connects as. Its rollback is db/rollback/0144_collection_done_closures.rollback.sql (run only after
-- a separate approval, through scripts/collection-0144/rollback.ts).
--
-- ORDER: needs 0119 (collection_closures). Its content touches nothing else, so it is independent of 0120–0143; but
-- production's ledger is applied strictly in file order, so there it comes after 0143.
--
-- THE WORKFLOW it serves (the app decides every move; this file only lets the table record it):
--   - Collection Done (Collection Tracker) and Payment Done (Commitments) move the company to Collection Logs.
--   - A confirmed Bulk Upload line with Debit and Credit both zero (a dash or a blank is zero) moves a company to
--     Collection Logs, as before, and leaves a company already there in Logs.
--   - A company in Logs returns to the Tracker ONLY when a newly confirmed Bulk Upload lists it with a non-zero Debit
--     or a non-zero Credit. A company the upload leaves out stays in Logs.
--   - Every episode is history: returning to the Tracker marks the open episode reopened, it never deletes it.
--
-- WHAT. Widens three CHECK constraints of collection_closures and relaxes one NOT NULL (final_outstanding). Nothing
-- else changes: no table, column, index or row is added or removed, no row is written, and every existing row already
-- satisfies the new rules:
--   - close_reason may also be 'collection_done': a person marked the company Collection Done or Payment Done.
--     closed_by_id and closed_at say who and when, close_source_key says where. 'outstanding_zero' stays the ₹0 rule.
--   - final_outstanding may be NULL, and only for 'collection_done': outstanding is never worked out from Debit and
--     Credit, so a person's decision records none. An 'outstanding_zero' closure must still record exactly 0.
--   - reopen_reason: every reopening the app records is 'outstanding_positive' (the name is historical — it means a
--     non-zero Debit or Credit in a confirmed upload, either side, negative included). 'listed_in_upload' is also
--     allowed, for COMPATIBILITY only: the app never writes it, but its check that this migration is applied looks for
--     both new values, and Collection Logs can show it. Being listed in an upload does NOT by itself reopen a company.
--
-- Until this is applied the app keeps today's rules: Collection Done and Payment Done say this migration is pending
-- and write nothing, and a confirmed upload moves companies by the zero / non-zero rule above.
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
