import "server-only";

/**
 * The Customer Master bulk import, on the server: one batch of rows (at most
 * IMPORT_SERVER_MAX_ROWS), saved in one transaction.
 *
 * - Every row is cleaned again here (`cleanRow`) — the browser's preview is a
 *   preview, never trusted.
 * - Company names are matched again here, inside the transaction and under a
 *   lock, against every saved record: complete, draft and recycled. That is
 *   what makes importing the same file twice create nothing the second time,
 *   and two people importing at once unable to create one company twice.
 * - New companies go in with one INSERT per table for the whole batch.
 * - "Fill blank fields only" fills, and never overwrites
 *   (lib/forms/client-import-fill.ts).
 * - If the batch's transaction fails, each of its rows is tried again on its
 *   own, so one bad row costs that row and not its 199 neighbours.
 */
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerAddresses,
  customerBankAccounts,
  customerContacts,
  customerMasters,
  customerProductMap,
} from "@/db/schema";
import { ClientKycSchema } from "@/lib/validators/client-kyc";
import type { ClientBulkRosters } from "@/lib/queries/client-bulk-options";
import { recordCreditLimitChange } from "@/lib/masters/credit-limit";
import { customerMasterEditor } from "@/lib/masters/customer-0145";
import { companyKey } from "@/lib/masters/customer-keys";
import type { SheetRow } from "./client-bulk-columns";
import { rowToKycInput } from "./client-bulk-row";
import {
  kycAddressRows,
  kycBankRows,
  kycColumnValues,
  kycContactRows,
  kycProductRows,
  type KycValues,
} from "./client-kyc-rows";
import { cleanRow, type ClearedCell, type RowOutcome } from "./client-import-plan";
import {
  fillAddress,
  fillBank,
  fillContact,
  fillCustomer,
  pickPrimary,
  type FillCustomer,
} from "./client-import-fill";

export type ImportMode = "skip" | "fill";

export interface ImportRowInput {
  rowNo: number;
  values: SheetRow;
}

interface Prepared {
  rowNo: number;
  company: string;
  key: string;
  v: KycValues;
  flags: SheetRow;
  cleared: ClearedCell[];
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The stage order a name match prefers: a complete record, then a draft, then the Recycle Bin. */
const STAGE_RANK: Record<string, number> = { complete: 0, draft: 1, recycled: 2 };

const yesNo = (v: string | undefined) => (v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The rows of a raw query, from either driver: postgres-js gives an array, PGlite `{ rows }`. */
function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : ((res as { rows?: T[] })?.rows ?? [])) as T[];
}

/**
 * The next `n` customer codes — the same numbering as `nextCustomerCodes`
 * (app/(masters-module)/masters/actions.ts), drawn inside this transaction so
 * the batch holds one connection from its first read to its commit.
 */
async function nextCodes(tx: Tx, n: number): Promise<string[]> {
  const res = await tx.execute(
    sql`select lpad(nextval('customer_masters_code_seq')::text, 5, '0') as code from generate_series(1, ${n})`,
  );
  return rowsOf<{ code: string }>(res).map((r) => r.code);
}

function failure(err: unknown): string {
  const e = err as { message?: string; cause?: { message?: string } };
  return `Could not save: ${e?.cause?.message ?? e?.message ?? String(err)}`;
}

/**
 * Import one batch. Returns one outcome per row sent, in row order.
 *
 * `stampEditor` — whether `customer_masters.updated_by_id` exists yet
 * (lib/masters/customer-0145.ts); a fill records who made it only then.
 */
export async function runClientImportBatch(opts: {
  meId: string;
  mode: ImportMode;
  rows: readonly ImportRowInput[];
  ctx: ClientBulkRosters;
  stampEditor: boolean;
}): Promise<RowOutcome[]> {
  const outcomes: RowOutcome[] = [];
  const prepared: Prepared[] = [];

  for (const { rowNo, values } of opts.rows) {
    const cleaned = cleanRow(values, opts.ctx.options);
    const company = cleaned.values.name ?? (values.name ?? "").trim();
    if (cleaned.blocked) {
      outcomes.push({ rowNo, company, status: "failed", reason: cleaned.blocked, cleared: cleaned.cleared });
      continue;
    }
    const parsed = ClientKycSchema.safeParse(rowToKycInput(cleaned.values, opts.ctx));
    if (!parsed.success) {
      outcomes.push({
        rowNo,
        company,
        status: "failed",
        reason: parsed.error.issues[0]?.message ?? "Please check the values.",
        cleared: cleaned.cleared,
      });
      continue;
    }
    prepared.push({
      rowNo,
      company,
      key: companyKey(company),
      v: parsed.data,
      flags: cleaned.values,
      cleared: cleaned.cleared,
    });
  }

  if (prepared.length > 0) {
    let saved: Saved;
    try {
      saved = await db.transaction((tx) => saveRows(tx, prepared, opts));
    } catch {
      // The batch failed as a whole. Each row again, on its own, so only the
      // rows that really cannot be saved are reported as failed.
      saved = { outcomes: [], creditLimits: [] };
      for (const p of prepared) {
        try {
          const one = await db.transaction((tx) => saveRows(tx, [p], opts));
          saved.outcomes.push(...one.outcomes);
          saved.creditLimits.push(...one.creditLimits);
        } catch (err) {
          saved.outcomes.push({
            rowNo: p.rowNo,
            company: p.company,
            status: "failed",
            reason: failure(err),
            cleared: p.cleared,
          });
        }
      }
    }
    outcomes.push(...saved.outcomes);
    // After the commit, the way every other credit-limit change is logged.
    for (const c of saved.creditLimits) {
      await recordCreditLimitChange(c.id, null, c.limit, opts.meId);
    }
  }

  return outcomes.sort((a, b) => a.rowNo - b.rowNo);
}

interface Saved {
  outcomes: RowOutcome[];
  /** Credit limits a fill set, to log once the transaction has committed. */
  creditLimits: { id: string; limit: number }[];
}

async function saveRows(
  tx: Tx,
  prepared: readonly Prepared[],
  opts: { meId: string; mode: ImportMode; stampEditor: boolean },
): Promise<Saved> {
  // One import at a time, across every server instance: the name check below
  // and the inserts after it must not interleave with another import's.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('customer-master-bulk-import'))`);

  /*
   * Every saved record's name, not a filtered `in (...)`: the match ignores
   * case and punctuation (`companyKey`), which SQL can't express against an
   * index, so a narrowed query would miss exactly the near-duplicates this is
   * for. One text column across the master is a cheap read.
   */
  const saved = await tx
    .select({
      id: customerMasters.id,
      name: customerMasters.name,
      stage: customerMasters.kycStage,
      createdAt: customerMasters.createdAt,
    })
    .from(customerMasters)
    .orderBy(asc(customerMasters.createdAt));
  const byKey = new Map<string, (typeof saved)[number]>();
  for (const r of saved) {
    const k = companyKey(r.name);
    const had = byKey.get(k);
    if (!had || (STAGE_RANK[r.stage] ?? 9) < (STAGE_RANK[had.stage] ?? 9)) byKey.set(k, r);
  }

  const outcomes: RowOutcome[] = [];
  const toInsert: Prepared[] = [];
  const toFill: { p: Prepared; id: string; name: string }[] = [];
  const firstRow = new Map<string, number>();

  for (const p of prepared) {
    const first = firstRow.get(p.key);
    if (first !== undefined) {
      outcomes.push({
        rowNo: p.rowNo,
        company: p.company,
        status: "skipped",
        reason: `Same company as row ${first} of this file.`,
        cleared: p.cleared,
      });
      continue;
    }
    firstRow.set(p.key, p.rowNo);
    const match = byKey.get(p.key);
    if (!match) {
      toInsert.push(p);
    } else if (match.stage === "draft") {
      outcomes.push({
        rowNo: p.rowNo,
        company: p.company,
        status: "skipped",
        reason: `Exists as a KYC draft ("${match.name}"). Finish or delete the draft first.`,
        id: match.id,
        cleared: p.cleared,
      });
    } else if (match.stage === "recycled") {
      outcomes.push({
        rowNo: p.rowNo,
        company: p.company,
        status: "skipped",
        reason: `Is in the Recycle Bin ("${match.name}"). Restore it instead.`,
        id: match.id,
        cleared: p.cleared,
      });
    } else if (opts.mode === "skip") {
      outcomes.push({
        rowNo: p.rowNo,
        company: p.company,
        status: "skipped",
        reason: `Already in the Customer Master as "${match.name}".`,
        id: match.id,
        cleared: p.cleared,
      });
    } else {
      toFill.push({ p, id: match.id, name: match.name });
    }
  }

  /* ── New companies: one INSERT per table for the whole batch ───────────── */
  if (toInsert.length > 0) {
    const codes = await nextCodes(tx, toInsert.length);
    const inserted = await tx
      .insert(customerMasters)
      .values(
        toInsert.map((p, i) => ({
          ...kycColumnValues(p.v, p.v.creditLimit === null ? null : String(p.v.creditLimit)),
          code: codes[i],
          kycStage: "complete" as const,
          // The record's own two flags. Both columns are NOT NULL, so a blank
          // cell has to mean something: Focused View off, and Active.
          focusedView: yesNo(p.flags.focusedView) === "yes",
          isActive: yesNo(p.flags.isActive) !== "inactive",
          createdById: opts.meId,
        })),
      )
      .returning({ id: customerMasters.id, code: customerMasters.code });
    const idByCode = new Map(inserted.map((r) => [r.code, r.id]));

    const contacts: ReturnType<typeof kycContactRows> = [];
    const addresses: ReturnType<typeof kycAddressRows> = [];
    const banks: ReturnType<typeof kycBankRows> = [];
    const products: ReturnType<typeof kycProductRows> = [];
    for (let i = 0; i < toInsert.length; i++) {
      const p = toInsert[i]!;
      const id = idByCode.get(codes[i]!);
      if (!id) throw new Error("A new customer's code did not come back.");
      contacts.push(...kycContactRows(id, p.v));
      addresses.push(...kycAddressRows(id, p.v));
      banks.push(...kycBankRows(id, p.v));
      products.push(...kycProductRows(id, p.v));
      outcomes.push({ rowNo: p.rowNo, company: p.company, status: "imported", id, cleared: p.cleared });
    }
    if (contacts.length > 0) await tx.insert(customerContacts).values(contacts);
    if (addresses.length > 0) await tx.insert(customerAddresses).values(addresses);
    if (banks.length > 0) await tx.insert(customerBankAccounts).values(banks);
    if (products.length > 0) await tx.insert(customerProductMap).values(products);
  }

  /* ── Fill blank fields only ────────────────────────────────────────────── */
  const creditLimits: Saved["creditLimits"] = [];
  if (toFill.length > 0) {
    const ids = toFill.map((f) => f.id);
    // Locked until the commit, so an edit made meanwhile can't be overwritten:
    // a field read blank here is still blank when it is filled.
    const current = await tx
      .select({
        id: customerMasters.id,
        salesRepId: customerMasters.salesRepId,
        volumeClass: customerMasters.volumeClass,
        exportClient: customerMasters.exportClient,
        referenceBy: customerMasters.referenceBy,
        customerTypes: customerMasters.customerTypes,
        industryTypes: customerMasters.industryTypes,
        tags: customerMasters.tags,
        gstin: customerMasters.gstin,
        state: customerMasters.state,
        website: customerMasters.website,
        gstRegistrationType: customerMasters.gstRegistrationType,
        panNo: customerMasters.panNo,
        tinNumber: customerMasters.tinNumber,
        msmeUdyamNo: customerMasters.msmeUdyamNo,
        iecNumber: customerMasters.iecNumber,
        currency: customerMasters.currency,
        country: customerMasters.country,
        creditLimit: customerMasters.creditLimit,
        creditPeriodDays: customerMasters.creditPeriodDays,
        paymentTerms: customerMasters.paymentTerms,
        freightCharges: customerMasters.freightCharges,
        transporter: customerMasters.transporter,
        quantityDeviation: customerMasters.quantityDeviation,
        otherReferences: customerMasters.otherReferences,
        notes: customerMasters.notes,
        city: customerMasters.city,
      })
      .from(customerMasters)
      .where(inArray(customerMasters.id, ids))
      .for("update");
    const byId = new Map(current.map((r) => [r.id, r]));

    const [contacts, addresses, banks, links] = [
      await tx.select().from(customerContacts).where(inArray(customerContacts.customerMasterId, ids)),
      await tx.select().from(customerAddresses).where(inArray(customerAddresses.customerMasterId, ids)),
      await tx
        .select()
        .from(customerBankAccounts)
        .where(inArray(customerBankAccounts.customerMasterId, ids)),
      await tx
        .select({ customerId: customerProductMap.customerId })
        .from(customerProductMap)
        .where(inArray(customerProductMap.customerId, ids)),
    ];
    const group = <T extends { customerMasterId: string }>(rows: T[]) => {
      const m = new Map<string, T[]>();
      for (const r of rows) m.set(r.customerMasterId, [...(m.get(r.customerMasterId) ?? []), r]);
      return m;
    };
    const contactsBy = group(contacts);
    const addressesBy = group(addresses);
    const banksBy = group(banks);
    const hasProducts = new Set(links.map((l) => l.customerId));

    const touched: string[] = [];
    for (const { p, id, name } of toFill) {
      const cur = byId.get(id);
      if (!cur) throw new Error("A matched customer disappeared during the import.");
      const filled: string[] = [];
      const notes: string[] = [];

      const { id: _id, ...currentFields } = cur;
      const customer = fillCustomer(currentFields as FillCustomer, p.v);
      if (customer.filled.length > 0) {
        await tx
          .update(customerMasters)
          .set({
            ...(customer.patch as Partial<typeof customerMasters.$inferInsert>),
            updatedAt: new Date(),
          })
          .where(eq(customerMasters.id, id));
        filled.push(...customer.filled);
        if (customer.patch.creditLimit != null) {
          creditLimits.push({ id, limit: Number(customer.patch.creditLimit) });
        }
      }

      /* The primary contact — or a first contact, if it has none. */
      const contactRow = p.v.contacts[0];
      const primaryContact = pickPrimary(contactsBy.get(id) ?? []);
      const contact = fillContact(primaryContact, contactRow);
      if (contact.kind === "insert") {
        await tx.insert(customerContacts).values(kycContactRows(id, p.v));
        filled.push("Contact");
      } else if (contact.kind === "update") {
        await tx.update(customerContacts).set(contact.patch).where(eq(customerContacts.id, primaryContact!.id));
        filled.push(...contact.filled);
      } else if (contact.kind === "different") {
        notes.push(contact.note);
      }

      /* The primary (oldest) address — or a first address. */
      const addressRow = p.v.addresses[0];
      const primaryAddress = pickPrimary(addressesBy.get(id) ?? []);
      const address = fillAddress(primaryAddress, addressRow);
      if (address.kind === "insert") {
        await tx.insert(customerAddresses).values(kycAddressRows(id, p.v));
        filled.push("Address");
      } else if (address.kind === "update") {
        await tx.update(customerAddresses).set(address.patch).where(eq(customerAddresses.id, primaryAddress!.id));
        filled.push(...address.filled);
      } else if (address.kind === "different") {
        notes.push(address.note);
      }

      /* The primary bank account — or a first account. */
      const bankRow = p.v.bankAccounts[0];
      const primaryBank = pickPrimary(banksBy.get(id) ?? []);
      const bank = fillBank(primaryBank, bankRow);
      if (bank.kind === "insert") {
        await tx.insert(customerBankAccounts).values(kycBankRows(id, p.v));
        filled.push("Bank Account");
      } else if (bank.kind === "update") {
        await tx.update(customerBankAccounts).set(bank.patch).where(eq(customerBankAccounts.id, primaryBank!.id));
        filled.push(...bank.filled);
      } else if (bank.kind === "different") {
        notes.push(bank.note);
      }

      /* Product Types: only when it has none. */
      if (!hasProducts.has(id) && p.v.productIds.length > 0) {
        await tx.insert(customerProductMap).values(kycProductRows(id, p.v));
        filled.push("Product Types");
      }

      if (filled.length > 0) {
        touched.push(id);
        outcomes.push({
          rowNo: p.rowNo,
          company: p.company,
          status: "updated",
          reason: [`Filled ${filled.length} blank field${filled.length === 1 ? "" : "s"} of "${name}".`, ...notes].join(" "),
          id,
          filled,
          cleared: p.cleared,
        });
      } else {
        outcomes.push({
          rowNo: p.rowNo,
          company: p.company,
          status: "skipped",
          reason: [`Already in the Customer Master as "${name}" — no blank field to fill.`, ...notes].join(" "),
          id,
          cleared: p.cleared,
        });
      }
    }

    if (touched.length > 0) {
      // A fill that changed only a contact, address or bank account still
      // counts as an edit of the customer.
      await tx
        .update(customerMasters)
        .set({ updatedAt: new Date() })
        .where(inArray(customerMasters.id, touched));
      if (opts.stampEditor) {
        await tx
          .update(customerMasterEditor)
          .set({ updatedById: opts.meId })
          .where(inArray(customerMasterEditor.id, touched));
      }
    }
  }

  return { outcomes, creditLimits };
}
