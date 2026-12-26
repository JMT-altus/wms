/**
 * The database-free half of lib/vendors/vendor-0146.ts: the probe's SQL and the full view of `vendor_masters`, kept
 * apart from `@/lib/db` so a test can use them against an in-memory database without loading the app's connection.
 */
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * `vendor_masters` with every column, the ones 0146 adds included.
 *
 * `vendorMasters` in db/schema.ts declares only the columns 0122 created, because Drizzle names every declared column
 * in each INSERT and SELECT: declaring 0146's there would break Tally Data Import and the Vendor Master page before the
 * migration is applied. Every reader and writer that needs 0146's columns uses this table instead — and only after
 * `vendor0146()` says they exist.
 */
export const vendorMasterFull = pgTable("vendor_masters", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull(),
  code: text("code"),
  gstin: text("gstin"),
  panNo: text("pan_no"),
  tallyGroup: text("tally_group"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  state: text("state"),
  creditPeriodDays: integer("credit_period_days"),
  isActive: boolean("is_active").notNull().default(true),
  importBatchId: uuid("import_batch_id"),
  createdById: uuid("created_by_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /* ── 0146 ── */
  tallyGuid: text("tally_guid"),
  otherGstin: text("other_gstin"),
  gstRegistrationType: text("gst_registration_type"),
  tinNo: text("tin_no"),
  mailingName: text("mailing_name"),
  alias: text("alias"),
  notes: text("notes"),
  website: text("website"),
  msmeNo: text("msme_no"),
  paymentTerms: text("payment_terms"),
  /** Every Tally column that is not a main field, by its heading. Blank values are not stored. */
  tallyData: jsonb("tally_data").$type<Record<string, string>>().notNull().default({}),
  /** The file's original text where it differs from what a main field holds, by heading. Read-only. */
  asImported: jsonb("as_imported").$type<Record<string, string>>().notNull().default({}),
  updatedById: uuid("updated_by_id"),
  vendorImportBatchId: uuid("vendor_import_batch_id"),
});

export type VendorMasterFull = typeof vendorMasterFull.$inferSelect;

/** Does this database have everything 0146 adds? One row, one boolean. */
export const VENDOR_0146_PROBE = `select (
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'vendor_masters' and column_name = 'vendor_import_batch_id'
  )
  and to_regclass('public.vendor_contacts') is not null
  and to_regclass('public.vendor_addresses') is not null
  and to_regclass('public.vendor_bank_accounts') is not null
  and to_regclass('public.vendor_bank_account_events') is not null
  and to_regclass('public.vendor_duplicate_reviews') is not null
  and to_regclass('public.vendor_import_batches') is not null
  and to_regclass('public.vendor_masters_code_seq') is not null
) as "ready"`;
