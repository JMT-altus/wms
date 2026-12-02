import "server-only";

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { MOBILE_CORS } from "@/lib/auth/mobile";

/**
 * Helpers shared by the JMT mobile Weekly Goals endpoints (not a route).
 */

/** What the web actions revalidate after a goal is written, minus the cache tag:
 *  updateTag is only allowed inside server actions, and no cached read uses the
 *  weekly-goals tag (the Weekly Goals pages render fresh on every request). */
export function revalidateGoalPages() {
  try {
    revalidatePath("/weekly-goals");
    revalidatePath("/weekly-goals/dashboard");
  } catch {
    // Never let a cache hint turn a saved goal into an error.
  }
}

/** The shared write code answers with the web's own messages; give each an HTTP status. */
export function statusForGoalError(error: string): number {
  if (error === "Goal not found") return 404;
  if (error.startsWith("You can only") || error.startsWith("Only an admin")) return 403;
  if (error.startsWith("Too many")) return 429;
  if (error.startsWith("DB:") || error === "Insert returned no row") return 500;
  return 400;
}

export function goalError(error: string) {
  return NextResponse.json({ error, message: error }, { status: statusForGoalError(error), headers: MOBILE_CORS });
}
