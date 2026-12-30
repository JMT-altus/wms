import "server-only";
import { cache } from "react";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/** Whether migration 0147 (the HR tables) has been applied to this database. Once true it stays true. */
let ready = false;
export const hrSchemaReady = cache(async (): Promise<boolean> => {
  if (ready) return true;
  const rows = (await db.execute(sql`select to_regclass('public.hr_assets') is not null as ok`)) as unknown as { ok: boolean }[];
  ready = Boolean(rows[0]?.ok);
  return ready;
});
