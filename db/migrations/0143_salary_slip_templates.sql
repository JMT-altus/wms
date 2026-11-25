-- 0143 Salary slip templates — how View slip and Download PDF lay a salary slip out.
--
-- NOT APPLIED. Apply it — after its own approval — ONLY through its hash-pinned runner: scripts/salary-0143/preflight.ts,
-- then apply.ts, then verify.ts. Never through pnpm db:migrate. Its rollback is
-- db/rollback/0143_salary_slip_templates.rollback.sql, run only through scripts/salary-0143/rollback.ts.
--
-- ORDER: after 0142. The runner refuses unless 0142 is the last and most recently applied file in the ledger and
-- nothing from 0143 on is recorded (production after 0142: 155 ledger rows and 174 public tables → 156 and 175).
--
-- WHAT. One new table, salary_slip_templates: each save of the template (Employees → Salary Slip → Edit template) is a
-- new numbered version, with who saved it and when. Versions are never edited or deleted — a slip uses the newest
-- version in force when its salary run was generated (or a later one saved "for slips already generated too"), so an
-- older slip keeps its look. Settings are layout only (lib/salary/slip-template.ts); no salary figure is stored here and
-- no existing table, row, column or function is changed.
--
-- RLS on, no policies, REST roles revoked. Safe to re-run.

CREATE TABLE IF NOT EXISTS "salary_slip_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "version_no" integer NOT NULL,
  "settings" jsonb NOT NULL,
  "applies_to_earlier" boolean NOT NULL DEFAULT false,
  "created_by_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "created_by_name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "salary_slip_templates_version_no_unique" UNIQUE ("version_no"),
  CONSTRAINT "salary_slip_templates_version_check" CHECK ("version_no" >= 1),
  CONSTRAINT "salary_slip_templates_settings_check" CHECK (jsonb_typeof("settings") = 'object'),
  CONSTRAINT "salary_slip_templates_settings_size_check" CHECK (octet_length("settings"::text) <= 1048576),
  CONSTRAINT "salary_slip_templates_name_check" CHECK (length(btrim("created_by_name")) BETWEEN 1 AND 200)
);

-- Versions are kept as saved: no edit, no delete. The one change allowed is the database's own ON DELETE SET NULL of
-- created_by_id when that employee is deleted (the name stays).
CREATE OR REPLACE FUNCTION "salary_slip_templates_keep"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."created_by_id" IS NOT NULL AND NEW."created_by_id" IS NULL
     AND NEW."id" = OLD."id" AND NEW."version_no" = OLD."version_no" AND NEW."settings" = OLD."settings"
     AND NEW."applies_to_earlier" = OLD."applies_to_earlier" AND NEW."created_by_name" = OLD."created_by_name" AND NEW."created_at" = OLD."created_at" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Salary slip template versions are kept as they were saved' USING ERRCODE = 'check_violation';
END
$$;
DROP TRIGGER IF EXISTS "salary_slip_templates_keep" ON "salary_slip_templates";
CREATE TRIGGER "salary_slip_templates_keep" BEFORE UPDATE OR DELETE ON "salary_slip_templates" FOR EACH ROW EXECUTE FUNCTION "salary_slip_templates_keep"();

COMMENT ON TABLE "salary_slip_templates" IS 'Salary slip layout versions (Employees → Salary Slip → Edit template). Each save is a new version; never edited or deleted. Layout only — salary figures stay in salary_runs.';

ALTER TABLE "salary_slip_templates" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.salary_slip_templates FROM %I', r);
    END IF;
  END LOOP;
END
$$;
