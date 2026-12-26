/**
 * Whether this database has migration 0146 (the full Vendor Master) yet.
 *
 * The code and the migration reach a database separately: the push is one step, pasting 0146 into the SQL Editor is
 * another. So every screen and action that needs 0146 asks here first. Until it is in, the Vendor Master shows the list
 * it always has, read-only, with a note; Tally Data Import saves vendors exactly as before.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { VENDOR_0146_PROBE } from "./vendor-0146-probe";

export { vendorMasterFull, type VendorMasterFull } from "./vendor-0146-probe";

/**
 * Once it is there it stays there (0146 only adds), so a yes is kept for the life of the process. A no is asked again
 * after a minute, so applying the migration takes effect without a restart.
 */
const RECHECK_MS = 60_000;
let cached: { ready: boolean; at: number } | null = null;

export async function vendor0146(): Promise<boolean> {
  const now = Date.now();
  if (cached && (cached.ready || now - cached.at < RECHECK_MS)) return cached.ready;
  try {
    const res: unknown = await db.execute(sql.raw(VENDOR_0146_PROBE));
    // postgres-js returns the rows as an array; PGlite (the tests) as `{ rows }`.
    const rows = (Array.isArray(res) ? res : ((res as { rows?: unknown[] })?.rows ?? [])) as { ready: boolean }[];
    const ready = rows[0]?.ready === true;
    cached = { ready, at: now };
    return ready;
  } catch {
    // A probe that cannot run says "not there": the screens then work as before 0146. Not cached, so it is retried.
    return false;
  }
}

/** For tests: set what the probe reports, or forget it. */
export function __resetVendor0146ForTests(ready?: boolean): void {
  cached = ready === undefined ? null : { ready, at: Date.now() };
}

/** What an action says when 0146 is not applied yet. */
export const NEEDS_0146 =
  "Adding, editing and importing vendors start once migration 0146 is applied. The list below is read-only until then.";
