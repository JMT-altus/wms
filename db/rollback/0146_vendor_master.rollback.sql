-- Rollback of 0146 Vendor Master. Run ONLY after a separate approval.
--
-- WARNING: this DELETES what 0146 added, including data saved since: every vendor contact, address and bank account,
-- the bank change history, the "Not a duplicate" marks, the vendor import batches, and the new vendor columns (Tally ID,
-- Other GSTIN, GST Registration Type, TIN, Mailing name, Alias, Notes, Website, MSME no, Payment terms, the other Tally
-- fields, the as-imported text, who last edited, the import batch). Vendors themselves, their names, codes, GSTIN, PAN,
-- state, credit days and Tally Data Import links are kept. Export the Vendor Master first if any of it is needed.
--
-- After a rollback the app goes back to the read-only Vendor Master on its own (lib/vendors/vendor-0146.ts re-checks
-- within a minute).

BEGIN;

DROP INDEX IF EXISTS "vendor_masters_code_uq";
DROP INDEX IF EXISTS "vendor_masters_gstin_norm_idx";
DROP INDEX IF EXISTS "vendor_masters_tally_guid_uq";

DROP TABLE IF EXISTS "vendor_duplicate_reviews";
DROP TABLE IF EXISTS "vendor_bank_account_events";
DROP TABLE IF EXISTS "vendor_bank_accounts";
DROP TABLE IF EXISTS "vendor_addresses";
DROP TABLE IF EXISTS "vendor_contacts";

ALTER TABLE "vendor_masters" DROP CONSTRAINT IF EXISTS "vendor_masters_tally_data_object_check";
ALTER TABLE "vendor_masters" DROP CONSTRAINT IF EXISTS "vendor_masters_as_imported_object_check";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "vendor_import_batch_id";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "updated_by_id";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "as_imported";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "tally_data";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "payment_terms";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "msme_no";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "website";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "notes";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "alias";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "mailing_name";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "tin_no";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "gst_registration_type";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "other_gstin";
ALTER TABLE "vendor_masters" DROP COLUMN IF EXISTS "tally_guid";

DROP TABLE IF EXISTS "vendor_import_batches";

-- The codes already given out stay on their vendors. The series itself goes; re-applying 0146 starts it again after
-- the highest V-code saved, so no code is ever issued twice.
DROP SEQUENCE IF EXISTS "vendor_masters_code_seq";

COMMIT;
