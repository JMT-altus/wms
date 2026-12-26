-- 0146 Vendor Master — add, edit, bulk import, duplicate flags, missing data.
--
-- NOT APPLIED automatically. Paste this whole file into the Supabase SQL Editor and run it once (running it again is
-- harmless). Never through `pnpm db:migrate`. Its rollback is db/rollback/0146_vendor_master.rollback.sql.
--
-- ORDER: needs 0122 (vendor_masters, tally_import_batches) and the employees table. Independent of 0145. The app works
-- before 0146 is applied (lib/vendors/vendor-0146.ts): the Vendor Master shows its list read-only, and Tally Data
-- Import saves vendors exactly as before.
--
-- ADDS ONLY. No column, table or row is removed, and no saved value is changed:
--   1. vendor_import_batches  — one row per Vendor Master bulk import (kept apart from Tally Data Import's batches).
--   2. vendor_masters gains:  tally_guid (Tally ID), other_gstin, gst_registration_type, tin_no, mailing_name, alias,
--      notes, website, msme_no, payment_terms, tally_data (every other Tally column, by heading), as_imported (the
--      file's original text where it differs from a main field; read-only), updated_by_id (who last edited) and
--      vendor_import_batch_id.
--   3. vendor_contacts, vendor_addresses, vendor_bank_accounts — a vendor can have several of each.
--   4. vendor_bank_account_events — every bank change: who, when, old value, new value. Append-only.
--   5. vendor_duplicate_reviews — "Not a duplicate" marks, with undo (a mark is never deleted).
--   6. vendor_masters_code_seq — the vendor code series V00001, V00002 … A code is never reused: the series only moves
--      forward, and starts after the highest V-code already saved.
--   7. Indexes: Tally ID unique (when filled); vendor code unique (only if no two vendors share one today); an ordinary
--      index on the cleaned-up GSTIN. Two vendors MAY share a GSTIN: if this database has any unique rule on
--      vendor_masters' GSTIN alone (the migrations declare none), it is dropped.
--   8. Fills only what is blank: a vendor saved before 0146 without a code gets the next V-code; its phone, email and
--      address (old single columns) are copied into a contact and an address, if it has none yet.
--
-- Security as 0143 / 0145: row-level security on every new table, no policies, and the REST roles (anon,
-- authenticated) get nothing. The app reaches these tables only through the server.

-- 1 ── vendor import batches ────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "vendor_import_batches" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "file_name" text NOT NULL,
  "mode" text NOT NULL DEFAULT 'skip',
  "total_rows" integer NOT NULL DEFAULT 0,
  "created_rows" integer NOT NULL DEFAULT 0,
  "filled_rows" integer NOT NULL DEFAULT 0,
  "skipped_rows" integer NOT NULL DEFAULT 0,
  "created_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "vendor_import_batches_mode_check" CHECK ("mode" IN ('skip', 'fill')),
  CONSTRAINT "vendor_import_batches_counts_check" CHECK ("total_rows" >= 0 AND "created_rows" >= 0 AND "filled_rows" >= 0 AND "skipped_rows" >= 0)
);

-- 2 ── new vendor columns ───────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "tally_guid" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "other_gstin" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "gst_registration_type" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "tin_no" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "mailing_name" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "alias" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "website" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "msme_no" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "payment_terms" text;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "tally_data" jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "as_imported" jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "updated_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL;
ALTER TABLE "vendor_masters" ADD COLUMN IF NOT EXISTS "vendor_import_batch_id" uuid REFERENCES "vendor_import_batches"("id") ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vendor_masters_tally_data_object_check') THEN
    ALTER TABLE "vendor_masters" ADD CONSTRAINT "vendor_masters_tally_data_object_check" CHECK (jsonb_typeof("tally_data") = 'object');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vendor_masters_as_imported_object_check') THEN
    ALTER TABLE "vendor_masters" ADD CONSTRAINT "vendor_masters_as_imported_object_check" CHECK (jsonb_typeof("as_imported") = 'object');
  END IF;
END
$$;

-- 3 ── contacts, addresses, bank accounts ───────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "vendor_contacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendor_master_id" uuid NOT NULL REFERENCES "vendor_masters"("id") ON DELETE CASCADE,
  "name" text,
  "mobile" text,
  "phone" text,
  "fax" text,
  "email" text,
  "email_cc" text,
  "designation" text,
  "is_primary" boolean NOT NULL DEFAULT false,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "vendor_contacts_vendor_idx" ON "vendor_contacts" ("vendor_master_id");

CREATE TABLE IF NOT EXISTS "vendor_addresses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendor_master_id" uuid NOT NULL REFERENCES "vendor_masters"("id") ON DELETE CASCADE,
  "label" text,
  "line1" text,
  "line2" text,
  "line3" text,
  "line4" text,
  "line5" text,
  "city" text,
  "pin_code" text,
  "country" text,
  "is_primary" boolean NOT NULL DEFAULT false,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "vendor_addresses_vendor_idx" ON "vendor_addresses" ("vendor_master_id");

CREATE TABLE IF NOT EXISTS "vendor_bank_accounts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendor_master_id" uuid NOT NULL REFERENCES "vendor_masters"("id") ON DELETE CASCADE,
  "account_name" text,
  "bank_name" text,
  "account_no" text,
  "ifsc" text,
  "branch" text,
  "is_primary" boolean NOT NULL DEFAULT false,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "vendor_bank_accounts_vendor_idx" ON "vendor_bank_accounts" ("vendor_master_id");

-- 4 ── bank change history ──────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "vendor_bank_account_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendor_master_id" uuid REFERENCES "vendor_masters"("id") ON DELETE SET NULL,
  "vendor_name" text NOT NULL,
  "bank_account_id" uuid,
  "action" text NOT NULL,
  "old_value" jsonb,
  "new_value" jsonb,
  "source" text NOT NULL DEFAULT 'edit',
  "changed_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "changed_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "vendor_bank_account_events_action_check" CHECK ("action" IN ('added', 'changed', 'removed')),
  CONSTRAINT "vendor_bank_account_events_source_check" CHECK ("source" IN ('edit', 'import', 'tally'))
);
CREATE INDEX IF NOT EXISTS "vendor_bank_account_events_vendor_idx" ON "vendor_bank_account_events" ("vendor_master_id", "changed_at");
COMMENT ON TABLE "vendor_bank_account_events" IS 'Vendor Master: every change to a vendor''s bank accounts, with who, when, the old value and the new value. Append-only.';

-- 5 ── "Not a duplicate" marks ──────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "vendor_duplicate_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL,
  "group_key" text NOT NULL,
  "member_ids" uuid[] NOT NULL,
  "marked_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "marked_at" timestamptz NOT NULL DEFAULT now(),
  "undone_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "undone_at" timestamptz,
  CONSTRAINT "vendor_duplicate_reviews_kind_check" CHECK ("kind" IN ('gstin', 'name')),
  CONSTRAINT "vendor_duplicate_reviews_key_check" CHECK (length(btrim("group_key")) BETWEEN 1 AND 400),
  CONSTRAINT "vendor_duplicate_reviews_members_check" CHECK (cardinality("member_ids") BETWEEN 2 AND 500)
);
CREATE INDEX IF NOT EXISTS "vendor_duplicate_reviews_open_idx"
  ON "vendor_duplicate_reviews" ("kind", "group_key")
  WHERE "undone_at" IS NULL;

-- 6 ── the vendor code series ───────────────────────────────────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS "vendor_masters_code_seq" START WITH 1 INCREMENT BY 1 MINVALUE 1 NO CYCLE;

-- Start after the highest V-code already saved; never move the series back.
DO $$
DECLARE
  highest bigint;
  seq_last bigint;
  called boolean;
BEGIN
  SELECT max(substring("code" from 2)::bigint) INTO highest
  FROM "vendor_masters"
  WHERE "code" ~ '^[Vv][0-9]{1,15}$';
  SELECT last_value, is_called INTO seq_last, called FROM "vendor_masters_code_seq";
  IF highest IS NOT NULL AND (highest > seq_last OR (highest = seq_last AND NOT called)) THEN
    PERFORM setval('vendor_masters_code_seq', highest, true);
  END IF;
END
$$;

-- 8 ── fill only what is blank (vendors saved before 0146) ──────────────────────────────────────────────────────────
-- A vendor without a code gets the next one, oldest first; a code that is already taken is skipped, never reused.
DO $$
DECLARE
  v record;
  candidate text;
BEGIN
  FOR v IN SELECT "id" FROM "vendor_masters" WHERE "code" IS NULL OR btrim("code") = '' ORDER BY "created_at", "id" LOOP
    LOOP
      candidate := 'V' || lpad(nextval('vendor_masters_code_seq')::text, 5, '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM "vendor_masters" WHERE lower("code") = lower(candidate));
    END LOOP;
    UPDATE "vendor_masters" SET "code" = candidate WHERE "id" = v."id";
  END LOOP;
END
$$;

INSERT INTO "vendor_contacts" ("vendor_master_id", "phone", "email", "is_primary", "sort_order")
SELECT v."id", nullif(btrim(v."phone"), ''), nullif(btrim(v."email"), ''), true, 0
FROM "vendor_masters" v
WHERE (nullif(btrim(v."phone"), '') IS NOT NULL OR nullif(btrim(v."email"), '') IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "vendor_contacts" c WHERE c."vendor_master_id" = v."id");

INSERT INTO "vendor_addresses" ("vendor_master_id", "line1", "is_primary", "sort_order")
SELECT v."id", btrim(v."address"), true, 0
FROM "vendor_masters" v
WHERE nullif(btrim(v."address"), '') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "vendor_addresses" a WHERE a."vendor_master_id" = v."id");

-- 7 ── indexes ──────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS "vendor_masters_tally_guid_uq"
  ON "vendor_masters" (lower("tally_guid"))
  WHERE "tally_guid" IS NOT NULL AND btrim("tally_guid") <> '';

CREATE INDEX IF NOT EXISTS "vendor_masters_gstin_norm_idx"
  ON "vendor_masters" ((upper(regexp_replace("gstin", '\s+', '', 'g'))))
  WHERE "gstin" IS NOT NULL AND btrim("gstin") <> '';

-- The code is unique — but only made so if no two vendors share one today (Tally Data Import used to copy the file's
-- alias into it). If some do, nothing is changed and a notice says so; the app still never issues a code twice.
DO $$
BEGIN
  IF to_regclass('public.vendor_masters_code_uq') IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM "vendor_masters" WHERE "code" IS NOT NULL GROUP BY lower("code") HAVING count(*) > 1
    ) THEN
      RAISE NOTICE '0146: two or more vendors share a code, so vendor_masters_code_uq was not created.';
    ELSE
      CREATE UNIQUE INDEX "vendor_masters_code_uq" ON "vendor_masters" (lower("code")) WHERE "code" IS NOT NULL;
    END IF;
  END IF;
END
$$;

-- Relax: no uniqueness on a vendor's GSTIN alone. Expected to find nothing.
DO $$
DECLARE
  r record;
  gstin_att smallint;
BEGIN
  SELECT attnum INTO gstin_att
  FROM pg_attribute
  WHERE attrelid = 'public.vendor_masters'::regclass AND attname = 'gstin' AND NOT attisdropped;

  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.vendor_masters'::regclass
      AND con.contype = 'u'
      AND con.conkey = ARRAY[gstin_att]
  LOOP
    RAISE NOTICE '0146: dropping unique constraint % on vendor_masters(gstin)', r.conname;
    EXECUTE format('ALTER TABLE public.vendor_masters DROP CONSTRAINT %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT i.indexrelid::regclass::text AS index_name
    FROM pg_index i
    WHERE i.indrelid = 'public.vendor_masters'::regclass
      AND i.indisunique
      AND NOT i.indisprimary
      AND i.indnkeyatts = 1
      AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)
      AND (
        i.indkey[0] = gstin_att
        OR (i.indkey[0] = 0 AND pg_get_expr(i.indexprs, i.indrelid) ~* '\mgstin\M')
      )
  LOOP
    RAISE NOTICE '0146: dropping unique index % on vendor_masters(gstin)', r.index_name;
    EXECUTE 'DROP INDEX ' || r.index_name;
  END LOOP;
END
$$;

-- Security ─────────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "vendor_import_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_addresses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_bank_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_bank_account_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_duplicate_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vendor_masters" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      FOREACH t IN ARRAY ARRAY['vendor_import_batches', 'vendor_contacts', 'vendor_addresses', 'vendor_bank_accounts', 'vendor_bank_account_events', 'vendor_duplicate_reviews', 'vendor_masters'] LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
      END LOOP;
      EXECUTE format('REVOKE ALL ON SEQUENCE public.vendor_masters_code_seq FROM %I', r);
    END IF;
  END LOOP;
END
$$;
