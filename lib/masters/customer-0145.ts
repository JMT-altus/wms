/**
 * What migration 0145 added, and whether this database has it yet.
 *
 * 0145 adds `customer_masters.updated_by_id` (who last edited a customer) and
 * the `customer_duplicate_reviews` table ("Not a duplicate" marks). The code
 * that uses them can reach a database before the migration does: the push and
 * the migration are separate steps, run by hand. So every reader and writer of
 * either asks here first, and the Client Master keeps working without them —
 * "last edited by" is simply not recorded, and "Not a duplicate" says the
 * migration is needed.
 *
 * `updated_by_id` is not a column of `customerMasters` in db/schema.ts for the
 * same reason (see the note there): Drizzle names every declared column in each
 * INSERT, so declaring it would break every customer insert before 0145. It is
 * reached through `customerMasterEditor`, a two-column view of the same table
 * that only the 0145-aware code uses.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { CUSTOMER_0145_PROBE } from "./customer-0145-probe";

export { customerMasterEditor } from "./customer-0145-probe";

export interface Customer0145 {
  /** `customer_masters.updated_by_id` exists. */
  updatedBy: boolean;
  /** `customer_duplicate_reviews` exists. */
  reviews: boolean;
}

/**
 * Once both are there they stay there (0145 only adds), so a yes is kept for
 * the life of the process. A no is asked again after a minute, so applying the
 * migration takes effect without a restart.
 */
const RECHECK_MS = 60_000;
let cached: { value: Customer0145; at: number } | null = null;

export async function customer0145(): Promise<Customer0145> {
  const now = Date.now();
  if (cached && ((cached.value.updatedBy && cached.value.reviews) || now - cached.at < RECHECK_MS)) {
    return cached.value;
  }
  try {
    const res: unknown = await db.execute(sql.raw(CUSTOMER_0145_PROBE));
    // postgres-js returns the rows as an array; PGlite (the tests) as `{ rows }`.
    const rows = (Array.isArray(res) ? res : ((res as { rows?: unknown[] })?.rows ?? [])) as {
      updatedBy: boolean;
      reviews: boolean;
    }[];
    const row = rows[0];
    const value = { updatedBy: row?.updatedBy === true, reviews: row?.reviews === true };
    cached = { value, at: now };
    return value;
  } catch {
    // A probe that cannot run says "not there": the screens then work without
    // 0145's extras rather than failing on them. Not cached, so it is retried.
    return { updatedBy: false, reviews: false };
  }
}

/** For tests: set what the probe reports, or forget it. */
export function __resetCustomer0145ForTests(value?: Customer0145): void {
  cached = value ? { value, at: Date.now() } : null;
}
