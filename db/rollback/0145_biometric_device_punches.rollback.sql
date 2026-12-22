-- ROLLBACK of 0145 (biometric machine). Never put this file in db/migrations.
-- It refuses while any punch has been received, because the raw punches are history. Attendance rows are not touched.
DO $$
BEGIN
  IF to_regclass('public.biometric_punch_events') IS NOT NULL AND EXISTS (SELECT 1 FROM "biometric_punch_events") THEN
    RAISE EXCEPTION '0145 rollback refused: punches exist. Nothing was changed.' USING ERRCODE = 'restrict_violation';
  END IF;
END
$$;
DROP TABLE IF EXISTS "biometric_punch_events";
DROP TABLE IF EXISTS "biometric_pins";
DROP TABLE IF EXISTS "biometric_devices";
