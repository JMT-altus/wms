-- 0145 Biometric attendance machine (Identix K20 Pro, ADMS push) → attendance.
--
-- NOT APPLIED. Apply it after its own approval, as this one file (Supabase SQL editor or scripts/apply-migration.ts).
-- Rollback: db/rollback/0145_biometric_device_punches.rollback.sql.
--
-- WHAT. Three new tables. No existing table, column or row is changed, so the app behaves as before until a machine is
-- registered. RLS on, no policies, REST roles revoked. Safe to re-run.

CREATE TABLE IF NOT EXISTS "biometric_devices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "serial_number" text NOT NULL,
  "name" text NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "last_seen_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "biometric_devices_serial_unique" UNIQUE ("serial_number")
);

-- Which employee a User ID (PIN) on a machine belongs to.
CREATE TABLE IF NOT EXISTS "biometric_pins" (
  "device_id" uuid NOT NULL REFERENCES "biometric_devices"("id") ON DELETE CASCADE,
  "pin" text NOT NULL,
  "employee_id" uuid NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("device_id", "pin")
);

-- Every punch received, kept even when it can't be matched to a person.
CREATE TABLE IF NOT EXISTS "biometric_punch_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "device_id" uuid NOT NULL REFERENCES "biometric_devices"("id") ON DELETE CASCADE,
  "pin" text NOT NULL,
  "punched_at" timestamptz NOT NULL,
  "device_status" text,
  "device_verify" text,
  "employee_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "outcome" text NOT NULL,
  "received_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "biometric_punch_events_once" UNIQUE ("device_id", "pin", "punched_at"),
  CONSTRAINT "biometric_punch_events_outcome_check"
    CHECK ("outcome" IN ('recorded', 'unmatched_pin', 'inactive_employee', 'duplicate_tap', 'not_needed'))
);
CREATE INDEX IF NOT EXISTS "biometric_punch_events_received_idx" ON "biometric_punch_events" ("received_at");

ALTER TABLE "biometric_devices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "biometric_pins" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "biometric_punch_events" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.biometric_devices, public.biometric_pins, public.biometric_punch_events FROM %I', r);
    END IF;
  END LOOP;
END
$$;
