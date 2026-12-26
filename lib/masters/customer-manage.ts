import "server-only";

/**
 * Deactivate / Activate and Delete permanently, for the Customer Master — the
 * writes, and the check of what a customer is linked to.
 *
 * No permission check here: the server actions that call these are admin-only
 * (app/(forms-module)/forms/client-kyc/customer-manage-actions.ts), and so is
 * every other caller. Every change is written to the existing audit log,
 * `settings_events`, under the scope "customer_master": who, when, and the
 * customer's name, code and GSTIN as they were.
 *
 * What blocks a delete (approved list):
 *   - a direct link: Tally documents, Tally outstanding lines, a Collection
 *     Master company, incentive history / B qualifications / F decisions,
 *     forecast lines and actuals, KYC attachments;
 *   - its sales-spine customer (`linked_customer_id`) having sales orders,
 *     client meetings or testimonials — an empty spine row does not block;
 *   - the same full name (case and extra spaces ignored) in tasks, collection
 *     follow-ups, outstanding contracts or outstanding collections, which
 *     refer to a customer by name only.
 * What is deleted with the customer: its contacts, addresses, bank accounts,
 * products, sales lines and credit-limit history (all ON DELETE CASCADE).
 * A customer with any link is never deleted, and no link is ever cleared.
 */

import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  clientMeetings,
  collectionFollowups,
  collectionMasterCompanies,
  customerAddresses,
  customerBankAccounts,
  customerContacts,
  customerCreditLimitEvents,
  customerMasters,
  customerProductMap,
  customerSalesLines,
  customers,
  departments,
  designations,
  documents,
  employees,
  forecastActuals,
  forecastLines,
  incentiveCalcBQualifications,
  incentiveCalcRepHistory,
  incentiveFDecisions,
  outstandingCollections,
  outstandingContracts,
  productCategories,
  products,
  productSkus,
  salesOrders,
  settingsEvents,
  tallyDocuments,
  tallyOutstandingLines,
  tasks,
  testimonials,
} from "@/db/schema";
import { TALLY_CATEGORIES, isTallyCategory } from "@/lib/tally/categories";
import { customer0145, customerMasterEditor } from "./customer-0145";
import {
  CUSTOMER_AUDIT_SCOPE,
  type Cell,
  type CheckedCustomer,
  type CustomerAuditEvent,
  type CustomerIdentity,
  type DeleteOutcome,
  type DeletedCustomer,
  type Rec,
} from "./customer-manage-shared";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Runner = typeof db | Tx;

/**
 * Every table with a foreign key to customer_masters, by what it means for a
 * delete. tests/integration/customer-manage.db.test.ts checks this against
 * db/schema.ts, so a new link cannot be added without deciding which it is.
 */
export const CUSTOMER_LINK_TABLES = {
  deletedWithCustomer: [
    "customer_contacts",
    "customer_addresses",
    "customer_bank_accounts",
    "customer_product_map",
    "customer_sales_lines",
    "customer_credit_limit_events",
  ],
  blocksDelete: [
    "tally_documents",
    "tally_outstanding_lines",
    "collection_master_companies",
    "incentive_calc_rep_history",
    "incentive_calc_b_qualifications",
    "incentive_f_decisions",
    "forecast_lines",
    "forecast_actuals",
    "documents",
  ],
} as const;

/* ── Links ───────────────────────────────────────────────────────────────── */

const n = sql<number>`count(*)::int`;

/** Rows of `table` whose `col` is one of `ids`, counted per id. */
async function countBy(run: Runner, table: PgTable, col: AnyPgColumn, ids: string[]): Promise<Map<string, number>> {
  const rows = await run
    .select({ id: col, n })
    .from(table)
    .where(inArray(col, ids))
    .groupBy(col);
  return new Map(rows.map((r) => [String(r.id), Number(r.n)]));
}

/** A name as compared for "same name": lower case, spaces trimmed and runs of white space made one. */
const nameKey = (c: AnyPgColumn): SQL => sql`lower(btrim(regexp_replace(${c}, '\\s+', ' ', 'g')))`;

/** Rows of `table` whose `col` is the full name of one of `ids`, counted per id. */
async function countSameName(run: Runner, table: PgTable, col: AnyPgColumn, ids: string[]): Promise<Map<string, number>> {
  const rows = await run
    .select({ id: customerMasters.id, n })
    .from(customerMasters)
    .innerJoin(table, sql`${nameKey(col)} = ${nameKey(customerMasters.name)}`)
    .where(inArray(customerMasters.id, ids))
    .groupBy(customerMasters.id);
  return new Map(rows.map((r) => [r.id, Number(r.n)]));
}

/** Records of the customer's sales-spine row (`customers`), counted per customer master id. */
async function countSpine(run: Runner, table: PgTable, col: AnyPgColumn, ids: string[]): Promise<Map<string, number>> {
  const rows = await run
    .select({ id: customerMasters.id, n })
    .from(customerMasters)
    .innerJoin(table, eq(col, customerMasters.linkedCustomerId))
    .where(inArray(customerMasters.id, ids))
    .groupBy(customerMasters.id);
  return new Map(rows.map((r) => [r.id, Number(r.n)]));
}

const tallyLabel = (type: string) => (isTallyCategory(type) ? TALLY_CATEGORIES[type].label : type);

/**
 * Why each customer cannot be deleted. A customer with no entry has no link.
 * Run inside the delete's transaction, after the customers are locked, it is
 * the re-check at the moment of deleting.
 */
export async function findCustomerLinks(run: Runner, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (ids.length === 0) return out;
  const add = (counts: Map<string, number>, reason: string) => {
    for (const [id, count] of counts) if (count > 0) out.set(id, [...(out.get(id) ?? []), `${reason} (${count.toLocaleString("en-IN")})`]);
  };

  // Queries run one after another: inside a transaction they share one connection anyway.
  const tally = await run
    .select({ id: tallyDocuments.customerMasterId, type: tallyDocuments.documentType, n })
    .from(tallyDocuments)
    .where(inArray(tallyDocuments.customerMasterId, ids))
    .groupBy(tallyDocuments.customerMasterId, tallyDocuments.documentType)
    .orderBy(tallyDocuments.documentType);
  for (const r of tally) {
    if (!r.id) continue;
    out.set(r.id, [...(out.get(r.id) ?? []), `Tally Data Import: ${tallyLabel(r.type)} (${Number(r.n).toLocaleString("en-IN")})`]);
  }
  add(await countBy(run, tallyOutstandingLines, tallyOutstandingLines.customerMasterId, ids), "Tally outstanding balance lines");
  add(await countBy(run, collectionMasterCompanies, collectionMasterCompanies.customerMasterId, ids), "Linked to a Collection Master company");
  add(await countBy(run, incentiveCalcRepHistory, incentiveCalcRepHistory.customerMasterId, ids), "Incentive history");
  add(await countBy(run, incentiveCalcBQualifications, incentiveCalcBQualifications.customerMasterId, ids), "Incentive B qualifications");
  add(await countBy(run, incentiveFDecisions, incentiveFDecisions.customerMasterId, ids), "Incentive F decisions");
  add(await countBy(run, forecastLines, forecastLines.customerMasterId, ids), "Forecast lines");
  add(await countBy(run, forecastActuals, forecastActuals.customerMasterId, ids), "Forecast actuals");
  add(await countBy(run, documents, documents.customerMasterId, ids), "KYC attachments");
  add(await countSpine(run, salesOrders, salesOrders.customerId, ids), "Sales orders");
  add(await countSpine(run, clientMeetings, clientMeetings.customerId, ids), "Client meetings");
  add(await countSpine(run, testimonials, testimonials.customerId, ids), "Testimonials");
  add(await countSameName(run, tasks, tasks.client, ids), "Same name found in tasks");
  add(await countSameName(run, collectionFollowups, collectionFollowups.partyName, ids), "Same name found in collection follow-ups");
  add(await countSameName(run, outstandingContracts, outstandingContracts.clientName, ids), "Same name found in outstanding contracts");
  add(await countSameName(run, outstandingCollections, outstandingCollections.clientName, ids), "Same name found in outstanding collections");
  return out;
}

const identity = (c: { id: string; name: string; code: string | null; gstin: string | null }): CustomerIdentity => ({
  id: c.id,
  name: c.name,
  code: c.code,
  gstin: c.gstin,
});

/** The ticked customers that are in the Customer Master, split by whether they can be deleted. */
export async function checkCustomersForDelete(ids: string[]): Promise<{ deletable: CheckedCustomer[]; blocked: CheckedCustomer[]; missing: string[] }> {
  const rows = await db
    .select({ id: customerMasters.id, name: customerMasters.name, code: customerMasters.code, gstin: customerMasters.gstin, isActive: customerMasters.isActive })
    .from(customerMasters)
    .where(and(inArray(customerMasters.id, ids), eq(customerMasters.kycStage, "complete")));
  const links = await findCustomerLinks(db, rows.map((r) => r.id));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const deletable: CheckedCustomer[] = [];
  const blocked: CheckedCustomer[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) continue;
    const reasons = links.get(id) ?? [];
    (reasons.length > 0 ? blocked : deletable).push({ ...identity(r), isActive: r.isActive, reasons });
  }
  return { deletable, blocked, missing: ids.filter((id) => !byId.has(id)) };
}

/* ── Audit ───────────────────────────────────────────────────────────────── */

/** One audit-log row for a customer, in the existing settings_events table. */
export function customerAuditRow(
  actorId: string,
  c: CustomerIdentity,
  event: CustomerAuditEvent,
  from: Record<string, unknown> | null,
  to: Record<string, unknown> | null,
  note: string,
): typeof settingsEvents.$inferInsert {
  const who = { name: c.name, code: c.code, gstin: c.gstin };
  return {
    scope: CUSTOMER_AUDIT_SCOPE,
    targetId: c.id,
    actorId,
    eventType: event,
    fromValue: from === null ? null : { ...who, ...from },
    toValue: to === null ? null : { ...who, ...to },
    note,
  };
}

/** The audit row for an Active change made from an edit (a cell, the Edit dialog or the Grid). */
export function activeChangeAuditRow(actorId: string, c: CustomerIdentity, from: boolean, to: boolean, where: string) {
  return customerAuditRow(actorId, c, to ? "activated" : "deactivated", { isActive: from }, { isActive: to }, where);
}

/* ── Deactivate / Activate ───────────────────────────────────────────────── */

/**
 * Mark the ticked customers active or inactive. Only those not already so are
 * changed (and logged); nothing else on them is touched, and no data is
 * removed. Customers no longer in the Customer Master are counted, not changed.
 */
export async function setCustomersActiveFor(ids: string[], active: boolean, actorId: string) {
  const has = await customer0145();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: customerMasters.id, name: customerMasters.name, code: customerMasters.code, gstin: customerMasters.gstin, isActive: customerMasters.isActive })
      .from(customerMasters)
      .where(and(inArray(customerMasters.id, ids), eq(customerMasters.kycStage, "complete")))
      .orderBy(asc(customerMasters.id))
      .for("update");
    const change = rows.filter((r) => r.isActive !== active);
    const updatedAt = new Date();
    if (change.length > 0) {
      const changeIds = change.map((r) => r.id);
      await tx.update(customerMasters).set({ isActive: active, updatedAt }).where(inArray(customerMasters.id, changeIds));
      if (has.updatedBy) {
        await tx.update(customerMasterEditor).set({ updatedById: actorId }).where(inArray(customerMasterEditor.id, changeIds));
      }
      await tx.insert(settingsEvents).values(
        change.map((r) =>
          customerAuditRow(
            actorId,
            identity(r),
            active ? "activated" : "deactivated",
            { isActive: !active },
            { isActive: active },
            active ? "Activated from the Customer Master" : "Deactivated from the Customer Master",
          ),
        ),
      );
    }
    return {
      changed: change.map(identity),
      unchanged: rows.length - change.length,
      missing: ids.length - rows.length,
      updatedAt: updatedAt.toISOString(),
    };
  });
}

/* ── Delete permanently ──────────────────────────────────────────────────── */

/** Dates as ISO text, numbers and text as they are: a record the browser can put in a sheet. */
function plain(row: Record<string, unknown>): Rec {
  const out: Rec = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = v instanceof Date ? v.toISOString() : v === undefined ? null : Array.isArray(v) ? v.join(", ") : (v as Cell);
  }
  return out;
}

function groupBy<T extends Record<string, unknown>>(rows: T[], key: keyof T): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const r of rows) {
    const id = String(r[key]);
    out.set(id, [...(out.get(id) ?? []), plain(r)]);
  }
  return out;
}

/** Every detail row of these customers, read just before they are deleted — the Excel the screen offers afterwards. */
async function snapshot(tx: Tx, list: (typeof customerMasters.$inferSelect)[]): Promise<Map<string, DeletedCustomer>> {
  const ids = list.map((c) => c.id);
  const repIds = [...new Set(list.map((c) => c.salesRepId).filter((x): x is string => Boolean(x)))];
  const reps =
    repIds.length > 0
      ? await tx.select({ id: employees.id, name: employees.name }).from(employees).where(inArray(employees.id, repIds))
      : [];
  const repName = new Map(reps.map((r) => [r.id, r.name]));
  const contacts = await tx
    .select({
      customerMasterId: customerContacts.customerMasterId,
      firstName: customerContacts.firstName,
      lastName: customerContacts.lastName,
      contactNo: customerContacts.contactNo,
      email: customerContacts.email,
      designation: designations.name,
      department: departments.name,
      contactType: customerContacts.contactType,
      isPrimary: customerContacts.isPrimary,
      notes: customerContacts.notes,
      sortOrder: customerContacts.sortOrder,
      createdAt: customerContacts.createdAt,
    })
    .from(customerContacts)
    .leftJoin(designations, eq(designations.id, customerContacts.designationId))
    .leftJoin(departments, eq(departments.id, customerContacts.departmentId))
    .where(inArray(customerContacts.customerMasterId, ids))
    .orderBy(asc(customerContacts.sortOrder), asc(customerContacts.createdAt));
  const addresses = await tx
    .select()
    .from(customerAddresses)
    .where(inArray(customerAddresses.customerMasterId, ids))
    .orderBy(asc(customerAddresses.sortOrder), asc(customerAddresses.createdAt));
  const banks = await tx
    .select()
    .from(customerBankAccounts)
    .where(inArray(customerBankAccounts.customerMasterId, ids))
    .orderBy(asc(customerBankAccounts.sortOrder), asc(customerBankAccounts.createdAt));
  const productRows = await tx
    .select({
      customerId: customerProductMap.customerId,
      category: productCategories.name,
      product: products.name,
      productCode: products.code,
      sku: productSkus.skuCode,
      note: customerProductMap.note,
      createdAt: customerProductMap.createdAt,
    })
    .from(customerProductMap)
    .leftJoin(productCategories, eq(productCategories.id, customerProductMap.categoryId))
    .leftJoin(products, eq(products.id, customerProductMap.productId))
    .leftJoin(productSkus, eq(productSkus.id, customerProductMap.skuId))
    .where(inArray(customerProductMap.customerId, ids))
    .orderBy(asc(customerProductMap.createdAt));
  const sales = await tx
    .select()
    .from(customerSalesLines)
    .where(inArray(customerSalesLines.customerMasterId, ids))
    .orderBy(asc(customerSalesLines.createdAt));
  const limits = await tx
    .select({
      customerId: customerCreditLimitEvents.customerId,
      previousLimit: customerCreditLimitEvents.previousLimit,
      newLimit: customerCreditLimitEvents.newLimit,
      changedBy: employees.name,
      createdAt: customerCreditLimitEvents.createdAt,
    })
    .from(customerCreditLimitEvents)
    .leftJoin(employees, eq(employees.id, customerCreditLimitEvents.changedById))
    .where(inArray(customerCreditLimitEvents.customerId, ids))
    .orderBy(asc(customerCreditLimitEvents.createdAt));

  const byC = groupBy(contacts, "customerMasterId");
  const byA = groupBy(addresses, "customerMasterId");
  const byB = groupBy(banks, "customerMasterId");
  const byP = groupBy(productRows, "customerId");
  const byS = groupBy(sales, "customerMasterId");
  const byL = groupBy(limits, "customerId");
  return new Map(
    list.map((c) => [
      c.id,
      {
        customer: plain({ ...c, salesRepName: c.salesRepId ? (repName.get(c.salesRepId) ?? null) : null }),
        contacts: byC.get(c.id) ?? [],
        addresses: byA.get(c.id) ?? [],
        bankAccounts: byB.get(c.id) ?? [],
        products: byP.get(c.id) ?? [],
        salesLines: byS.get(c.id) ?? [],
        creditLimitEvents: byL.get(c.id) ?? [],
      },
    ]),
  );
}

const GONE = "No longer in the Customer Master (already deleted, or moved to drafts or the Recycle Bin).";

/**
 * Delete these customers and their details, each with its own audit row.
 *
 * One transaction: the customers (and any sales-spine rows they point at) are
 * locked first, so no new linked record can be added to them meanwhile, then
 * every one is checked again for links — the check the person saw may be out
 * of date. A linked customer is skipped with its reasons. Each delete runs in
 * its own savepoint, so one that fails is reported and the rest still go.
 */
export async function deleteCustomersFor(ids: string[], actorId: string): Promise<DeleteOutcome> {
  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(customerMasters)
      .where(and(inArray(customerMasters.id, ids), eq(customerMasters.kycStage, "complete")))
      .orderBy(asc(customerMasters.id))
      .for("update");
    const spine = [...new Set(locked.map((c) => c.linkedCustomerId).filter((x): x is string => Boolean(x)))];
    if (spine.length > 0) {
      await tx.select({ id: customers.id }).from(customers).where(inArray(customers.id, spine)).orderBy(asc(customers.id)).for("update");
    }

    const links = await findCustomerLinks(tx, locked.map((c) => c.id));
    const byId = new Map(locked.map((c) => [c.id, c]));
    const outcome: DeleteOutcome = { deleted: [], skipped: [], failed: [] };
    const free: (typeof customerMasters.$inferSelect)[] = [];
    for (const id of ids) {
      const c = byId.get(id);
      if (!c) {
        outcome.skipped.push({ id, name: "", code: null, gstin: null, reasons: [GONE] });
        continue;
      }
      const reasons = links.get(id) ?? [];
      if (reasons.length > 0) outcome.skipped.push({ ...identity(c), reasons });
      else free.push(c);
    }
    if (free.length === 0) return outcome;

    const details = await snapshot(tx, free);
    for (const c of free) {
      const d = details.get(c.id)!;
      try {
        await tx.transaction(async (sp) => {
          await sp.delete(customerMasters).where(eq(customerMasters.id, c.id));
          await sp.insert(settingsEvents).values(
            customerAuditRow(
              actorId,
              identity(c),
              "deleted",
              {
                isActive: c.isActive,
                deletedWithIt: {
                  contacts: d.contacts.length,
                  addresses: d.addresses.length,
                  bankAccounts: d.bankAccounts.length,
                  products: d.products.length,
                  salesLines: d.salesLines.length,
                  creditLimitEvents: d.creditLimitEvents.length,
                },
              },
              null,
              "Deleted permanently from the Customer Master",
            ),
          );
        });
        outcome.deleted.push(d);
      } catch (err) {
        const e = err as { message?: string; cause?: { message?: string } };
        outcome.failed.push({ ...identity(c), error: e?.cause?.message ?? e?.message ?? String(err) });
      }
    }
    return outcome;
  });
}
