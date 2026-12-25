-- ROLLBACK of 0145 (Customer Master import, duplicate flags, who last edited). NEVER put this file in db/migrations:
-- nothing applies it automatically. Run it only after a separate approval, as this one file, in one transaction:
--   pnpm tsx --env-file=.env.local scripts/apply-migration.ts db/rollback/0145_customer_import_duplicates.rollback.sql
--
-- It refuses (raises, so the transaction changes nothing) while ANY "Not a duplicate" mark is saved: those marks are
-- history, and removing the table would lose them. With none, it removes what 0145 added:
--   - customer_duplicate_reviews and its index;
--   - customer_masters_gstin_norm_idx (an ordinary index — no data in it);
--   - customer_masters.updated_by_id. This loses only the "last edited by" stamp; updated_at stays.
-- It does NOT put back a unique rule on GSTIN that 0145 may have dropped (none is expected): customers who share a
-- GSTIN may exist by then, and a unique index would fail on them. And 'Consumer' stays in the GST Registration Type
-- list, because customers may already use it — deactivate it in Master Setup → Libraries if it is not wanted.
-- No customer, contact, address or bank row is changed or deleted.
DO $$
BEGIN
  IF to_regclass('public.customer_duplicate_reviews') IS NOT NULL AND EXISTS (SELECT 1 FROM "customer_duplicate_reviews") THEN
    RAISE EXCEPTION '0145 rollback refused: "Not a duplicate" marks exist (they are history). Nothing was changed.' USING ERRCODE = 'restrict_violation';
  END IF;
END
$$;
DROP INDEX IF EXISTS "customer_duplicate_reviews_open_idx";
DROP TABLE IF EXISTS "customer_duplicate_reviews";
DROP INDEX IF EXISTS "customer_masters_gstin_norm_idx";
ALTER TABLE "customer_masters" DROP COLUMN IF EXISTS "updated_by_id";
