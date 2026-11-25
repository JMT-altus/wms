-- ROLLBACK of 0143 (salary slip templates). NEVER put this file in db/migrations: nothing applies it automatically. Run
-- it only through the hash-pinned runner (scripts/salary-0143/rollback.ts), in ONE transaction, after a separate approval.
--
-- It refuses (raises, so the transaction changes nothing) while ANY template version is saved: removing the table would
-- lose every saved version (the slips would fall back to the built-in template). With none, it removes exactly what
-- 0143 added. Salary figures are untouched either way — they live in salary_runs.
DO $$
BEGIN
  IF to_regclass('public.salary_slip_templates') IS NOT NULL AND EXISTS (SELECT 1 FROM "salary_slip_templates") THEN
    RAISE EXCEPTION '0143 rollback refused: salary slip template versions exist (they are history). Nothing was changed.' USING ERRCODE = 'restrict_violation';
  END IF;
END
$$;
DROP TRIGGER IF EXISTS "salary_slip_templates_keep" ON "salary_slip_templates";
DROP TABLE IF EXISTS "salary_slip_templates";
DROP FUNCTION IF EXISTS "salary_slip_templates_keep"();
