/**
 * The database-free half of lib/masters/customer-0145.ts: the probe's SQL and
 * the two-column view of `customer_masters`, kept apart from `@/lib/db` so a
 * test can run the probe against an in-memory database without loading the
 * app's connection.
 */
import { pgTable, uuid } from "drizzle-orm/pg-core";

/** `customer_masters`, seen through only the column 0145 adds. */
export const customerMasterEditor = pgTable("customer_masters", {
  id: uuid("id").primaryKey(),
  updatedById: uuid("updated_by_id"),
});

/** Does this database have 0145's column and table? One row, two booleans. */
export const CUSTOMER_0145_PROBE = `select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'customer_masters' and column_name = 'updated_by_id'
  ) as "updatedBy",
  to_regclass('public.customer_duplicate_reviews') is not null as "reviews"`;
