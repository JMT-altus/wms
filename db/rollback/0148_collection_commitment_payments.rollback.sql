-- Rollback of 0148. DESTROYS every recorded commitment payment: export the table first if it holds rows.
-- Run only after a separate approval.
DROP TABLE IF EXISTS "collection_commitment_payments";
