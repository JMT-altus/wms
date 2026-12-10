-- ROLLBACK of 0144 (Collection Done / Payment Done closures, and the compatibility reopen reason 'listed_in_upload').
-- NEVER put this file in db/migrations: nothing applies it automatically. Run it only after a separate approval, in
-- ONE transaction, through scripts/collection-0144/rollback.ts.
--
-- It refuses (raises, so the transaction changes nothing) while ANY Collection Done / Payment Done closure, or any
-- reopening recorded as 'listed_in_upload', exists: those episodes are history, and the 0119 rules can't hold them.
-- With none, it restores exactly the 0119 constraints and NOT NULL. No row is changed or deleted either way.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "collection_closures" WHERE "close_reason" = 'collection_done' OR "reopen_reason" = 'listed_in_upload') THEN
    RAISE EXCEPTION '0144 rollback refused: Collection Done / Payment Done closures or "listed_in_upload" reopenings exist (they are history). Nothing was changed.' USING ERRCODE = 'restrict_violation';
  END IF;
END
$$;

ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_reopen_reason_check";
ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_reopen_reason_check"
  CHECK ("reopen_reason" IS NULL OR "reopen_reason" IN ('outstanding_positive'));

ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_zero_check";
ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_zero_check"
  CHECK ("close_reason" <> 'outstanding_zero' OR "final_outstanding" = 0);

ALTER TABLE "collection_closures" ALTER COLUMN "final_outstanding" SET NOT NULL;

ALTER TABLE "collection_closures" DROP CONSTRAINT IF EXISTS "collection_closures_close_reason_check";
ALTER TABLE "collection_closures" ADD CONSTRAINT "collection_closures_close_reason_check"
  CHECK ("close_reason" IN ('outstanding_zero'));
