import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { withDbRetry } from "@/lib/db/retry";
import { clients, customerMasters, tasks, type Client } from "@/db/schema";
import { CACHE_TAGS } from "@/lib/cache-tags";

/**
 * Active client names, alphabetical (case-insensitive). Drives the
 * "Client Name" picker on the New Task / Edit Task forms.
 *
 * Cached under the `clients` tag — the roster is identical for every
 * user and changes only when an admin creates/renames a client or any
 * authed user uses "+ Add new client…" (both write paths call
 * `updateTag(CACHE_TAGS.clients)`). 10-min TTL is just a safety net
 * for an invalidation we missed.
 */
export const listActiveClientNames = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await withDbRetry("active client names", () =>
      db
        .select({ name: clients.name })
        .from(clients)
        .where(eq(clients.isActive, true))
        .orderBy(asc(clients.name)),
    );
    // Postgres `order by name` is byte-order (uppercase before lowercase);
    // re-sort with a locale-aware collator so "app" and "AA Tech" land where
    // a human expects.
    return rows
      .map((r) => r.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  },
  ["list-active-client-names"],
  { tags: [CACHE_TAGS.clients], revalidate: 600 },
);

/**
 * Company names from the Customer Master — what a task's company picker offers.
 * Every onboarded customer, inactive and dormant ones included; drafts and the
 * Recycle Bin are not customers. Names only, each once.
 *
 * Cached for a minute: the Customer Master has several write paths, so a new
 * customer appears within that time without each having to clear a tag.
 */
export const listCustomerCompanyNames = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await withDbRetry("customer company names", () =>
      db
        .select({ name: customerMasters.name })
        .from(customerMasters)
        .where(eq(customerMasters.kycStage, "complete"))
        .orderBy(asc(customerMasters.name)),
    );
    return uniqueByName(rows.map((r) => r.name.trim()));
  },
  ["list-customer-company-names"],
  { tags: [CACHE_TAGS.clients], revalidate: 60 },
);

/** Alphabetical, ignoring case, without blanks or repeats. */
function uniqueByName(names: string[]): string[] {
  const byKey = new Map(names.filter(Boolean).map((n) => [n.toLowerCase(), n]));
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/**
 * What a task's company dropdown (and the task filters) offer: the Customer
 * Master's companies plus the WMS client list, which is where "+ Add new
 * client" saves. The two stay separate — nothing added in WMS is written to the
 * Customer Master.
 */
export async function listTaskCompanyNames(): Promise<string[]> {
  const [companies, wmsClients] = await Promise.all([listCustomerCompanyNames(), listActiveClientNames()]);
  return uniqueByName([...wmsClients, ...companies]);
}

export interface ClientWithCount extends Client {
  /** Tasks whose Client Name (tasks.title) matches this client, case-insensitive. */
  taskCount: number;
}

/**
 * Every client (active + inactive) plus a count of tasks filed under it.
 * Used by the /admin/clients management table. Sorted alphabetically to
 * match how the picker presents them.
 */
export async function listClientsWithCounts(): Promise<ClientWithCount[]> {
  const rows = await db
    .select({
      id: clients.id,
      name: clients.name,
      isActive: clients.isActive,
      sortOrder: clients.sortOrder,
      createdAt: clients.createdAt,
      updatedAt: clients.updatedAt,
      taskCount: sql<number>`count(${tasks.id})::int`,
    })
    .from(clients)
    .leftJoin(tasks, sql`lower(${tasks.title}) = lower(${clients.name})`)
    .groupBy(clients.id);
  return rows.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}
