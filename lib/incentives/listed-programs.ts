import { sql } from "drizzle-orm";
import { incentivePrograms } from "@/db/schema";

/**
 * Which incentive programmes the Incentive Tracker's programme pickers offer: every active programme, and any
 * inactive one that still has a calculated month (its records stay reachable). A DELETED programme — deactivated by
 * Incentive Rules → Delete programme, which is refused while any calculation exists — is therefore never offered.
 * Needs the calculation tables (0132); every caller already checks they are there first.
 */
export const listedProgram = sql`(${incentivePrograms.isActive} or exists (select 1 from incentive_calc_periods lp where lp.program_id = ${incentivePrograms.id}))`;
