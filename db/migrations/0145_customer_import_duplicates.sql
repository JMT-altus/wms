-- 0145 Customer Master — bulk import, duplicate flags and "who last edited".
--
-- NOT APPLIED automatically. Run it once, by hand, as this one file:
--   pnpm tsx --env-file=.env.local scripts/apply-migration.ts db/migrations/0145_customer_import_duplicates.sql
-- Never through `pnpm db:migrate`: that applies every pending file, and 0144 must only go through its own runner.
-- Its rollback is db/rollback/0145_customer_import_duplicates.rollback.sql (run only after a separate approval).
--
-- ORDER: needs 0081 (customer_masters, lookup_items) and 0088 (gst_registration_type). Touches nothing from 0144, BUT
-- apply it AFTER 0144: 0144's runner (scripts/collection-0144) refuses unless the database has exactly 175 tables, and
-- this file adds one (customer_duplicate_reviews). The app works before 0145 too (lib/masters/customer-0145.ts):
-- "who last edited" is simply not recorded and "Not a duplicate" is unavailable until it is applied.
--
-- ADDS OR RELAXES ONLY. No column is removed, no customer, contact, address or bank row is changed or deleted.
--   1. customer_masters.updated_by_id — who last edited the customer (updated_at already records when).
--   2. customer_duplicate_reviews — "Not a duplicate" marks on a group of customers, with who and when. Undo stamps
--      undone_by_id / undone_at; a mark is never deleted, so the history stays.
--   3. customer_masters_gstin_norm_idx — an ORDINARY (non-unique) index on the cleaned-up GSTIN (spaces removed, upper
--      case), for the "this GSTIN already belongs to …" warning. Two customers may share a GSTIN.
--   4. Relaxes: if this database has a UNIQUE constraint or UNIQUE index on customer_masters' GSTIN alone (db/schema.ts
--      and the migrations declare none), it is dropped; item 3 covers the lookups. Expected to find nothing.
--   5. 'Consumer' joins the GST Registration Type list (lookup_items), after Deemed Export.
--
-- RLS on the new table, no policies, REST roles revoked — as 0143. Safe to re-run: every step checks first.

-- 1 ── who last edited ─────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "customer_masters"
  ADD COLUMN IF NOT EXISTS "updated_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL;

-- 2 ── "Not a duplicate" marks ─────────────────────────────────────────────────────────────────────────────────────
-- kind       'gstin' (same GSTIN) or 'name' (possible duplicate by name)
-- group_key  the cleaned-up GSTIN or name the group shares
-- member_ids the customers in the group when it was marked. The mark only holds while the group's members are all
--            among these: a customer who joins the group later flags it again.
CREATE TABLE IF NOT EXISTS "customer_duplicate_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL,
  "group_key" text NOT NULL,
  "member_ids" uuid[] NOT NULL,
  "marked_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "marked_at" timestamptz NOT NULL DEFAULT now(),
  "undone_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "undone_at" timestamptz,
  CONSTRAINT "customer_duplicate_reviews_kind_check" CHECK ("kind" IN ('gstin', 'name')),
  CONSTRAINT "customer_duplicate_reviews_key_check" CHECK (length(btrim("group_key")) BETWEEN 1 AND 400),
  CONSTRAINT "customer_duplicate_reviews_members_check" CHECK (cardinality("member_ids") BETWEEN 2 AND 500)
);

CREATE INDEX IF NOT EXISTS "customer_duplicate_reviews_open_idx"
  ON "customer_duplicate_reviews" ("kind", "group_key")
  WHERE "undone_at" IS NULL;

COMMENT ON TABLE "customer_duplicate_reviews" IS 'Customer Master: "Not a duplicate" marks on a group of customers (same GSTIN, or a possible duplicate by name), with who marked it and when. Undo sets undone_at; rows are kept.';

ALTER TABLE "customer_duplicate_reviews" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.customer_duplicate_reviews FROM %I', r);
    END IF;
  END LOOP;
END
$$;

-- 3 ── an ordinary index on the cleaned-up GSTIN ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS "customer_masters_gstin_norm_idx"
  ON "customer_masters" ((upper(regexp_replace("gstin", '\s+', '', 'g'))))
  WHERE "gstin" IS NOT NULL AND btrim("gstin") <> '';

-- 4 ── relax: no uniqueness on GSTIN ───────────────────────────────────────────────────────────────────────────────
-- Only a UNIQUE rule whose one key is GSTIN (the column itself or an expression over it). The customer code's unique
-- index (0081, lower(code)) and the primary key are not touched.
DO $$
DECLARE
  r record;
  gstin_att smallint;
BEGIN
  SELECT attnum INTO gstin_att
  FROM pg_attribute
  WHERE attrelid = 'public.customer_masters'::regclass AND attname = 'gstin' AND NOT attisdropped;

  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.customer_masters'::regclass
      AND con.contype = 'u'
      AND con.conkey = ARRAY[gstin_att]
  LOOP
    RAISE NOTICE '0145: dropping unique constraint % on customer_masters(gstin)', r.conname;
    EXECUTE format('ALTER TABLE public.customer_masters DROP CONSTRAINT %I', r.conname);
  END LOOP;

  FOR r IN
    SELECT i.indexrelid::regclass::text AS index_name
    FROM pg_index i
    WHERE i.indrelid = 'public.customer_masters'::regclass
      AND i.indisunique
      AND NOT i.indisprimary
      AND i.indnkeyatts = 1
      AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)
      AND (
        i.indkey[0] = gstin_att
        OR (i.indkey[0] = 0 AND pg_get_expr(i.indexprs, i.indrelid) ~* '\mgstin\M')
      )
  LOOP
    RAISE NOTICE '0145: dropping unique index % on customer_masters(gstin)', r.index_name;
    EXECUTE 'DROP INDEX ' || r.index_name;
  END LOOP;
END
$$;

-- 5 ── Consumer in the GST Registration Type list ──────────────────────────────────────────────────────────────────
-- lookup_items is unique on (list_key, lower(label)) (0081), so a re-run — or an admin who already added it through
-- Master Setup → Libraries — is a no-op.
INSERT INTO lookup_items (list_key, label, sort_order) VALUES
  ('gst_registration_type', 'Consumer', 80)
ON CONFLICT DO NOTHING;
