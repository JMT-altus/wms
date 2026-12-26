/**
 * Writing a vendor once migration 0146 is in: a new vendor with its primary contact, address and bank account, and
 * "fill blank fields only" for a vendor already saved. Shared by New vendor, Bulk Import and Tally Data Import, so all
 * three number vendors from the one series (V00001, V00002 …) and record every bank account change the same way.
 *
 * No access checks here: every caller checks first. Every function takes the transaction it runs in.
 */
import { asc, desc, eq, sql } from "drizzle-orm";
import type { db } from "@/lib/db";
import { vendorAddresses, vendorBankAccountEvents, vendorBankAccounts, vendorContacts } from "@/db/schema";
import { vendorMasterFull } from "./vendor-0146-probe";
import { fieldsOf, type VendorTarget, type VendorValue } from "./vendor-fields";
import { vendorNameKey } from "./vendor-keys";

export type VendorQ = Pick<typeof db, "select" | "insert" | "update" | "delete" | "execute">;

/** postgres-js gives `execute` rows as an array; PGlite (the tests) as `{ rows }`. */
export const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : ((res as { rows?: unknown[] })?.rows ?? [])) as T[];

/** 1 → V00001. A number past 99999 keeps all its digits (V100000): a code is never cut short. */
export const formatVendorCode = (n: number | string): string => `V${String(n).padStart(5, "0")}`;

/**
 * The next free vendor code. A number the sequence has handed out is never handed out again, even when the save that
 * took it is rolled back, so a code is never reused. A code someone typed by hand that is already taken is skipped.
 */
export async function nextVendorCode(q: VendorQ): Promise<string> {
  for (let i = 0; i < 1000; i++) {
    const [r] = rowsOf<{ n: string | number }>(await q.execute(sql`select nextval('vendor_masters_code_seq')::text as n`));
    const code = formatVendorCode(String(r?.n ?? ""));
    const taken = rowsOf(await q.execute(sql`select 1 from vendor_masters where lower(code) = lower(${code}) limit 1`));
    if (taken.length === 0) return code;
  }
  throw new Error("Could not find a free vendor code.");
}

/** What is saved for one vendor: its main fields, its other Tally fields and the file's original text. */
export interface VendorRecordInput {
  values: Readonly<Record<string, VendorValue>>;
  tallyData?: Readonly<Record<string, string>>;
  asImported?: Readonly<Record<string, string>>;
}

export type VendorSource = "edit" | "import" | "tally";

const blankValue = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** The filled values of one record kind, by column. */
function columnsOf(target: VendorTarget, values: Readonly<Record<string, VendorValue>>): Record<string, VendorValue> {
  const out: Record<string, VendorValue> = {};
  for (const f of fieldsOf(target)) {
    const v = values[f.key];
    if (!blankValue(v)) out[f.column] = v ?? null;
  }
  return out;
}

export type BankSnapshot = Record<string, string | boolean | null>;
type BankRow = typeof vendorBankAccounts.$inferSelect;

/** A bank account as its history records it. */
export const bankSnapshot = (b: Partial<BankRow>): BankSnapshot => ({
  accountName: b.accountName ?? null,
  bankName: b.bankName ?? null,
  accountNo: b.accountNo ?? null,
  ifsc: b.ifsc ?? null,
  branch: b.branch ?? null,
  isPrimary: b.isPrimary ?? false,
});

export async function recordBankEvent(
  q: VendorQ,
  e: {
    vendorId: string | null;
    vendorName: string;
    bankAccountId: string | null;
    action: "added" | "changed" | "removed";
    oldValue: BankSnapshot | null;
    newValue: BankSnapshot | null;
    source: VendorSource;
    actorId: string | null;
  },
): Promise<void> {
  await q.insert(vendorBankAccountEvents).values({
    vendorMasterId: e.vendorId,
    vendorName: e.vendorName,
    bankAccountId: e.bankAccountId,
    action: e.action,
    oldValue: e.oldValue,
    newValue: e.newValue,
    source: e.source,
    changedById: e.actorId,
  });
}

/** The primary record of a kind — marked primary, else the first — optionally locked. */
export async function primaryContact(q: VendorQ, vendorId: string, lock = false) {
  const s = q
    .select()
    .from(vendorContacts)
    .where(eq(vendorContacts.vendorMasterId, vendorId))
    .orderBy(desc(vendorContacts.isPrimary), asc(vendorContacts.sortOrder), asc(vendorContacts.createdAt))
    .limit(1);
  return (await (lock ? s.for("update") : s))[0] ?? null;
}
export async function primaryAddress(q: VendorQ, vendorId: string, lock = false) {
  const s = q
    .select()
    .from(vendorAddresses)
    .where(eq(vendorAddresses.vendorMasterId, vendorId))
    .orderBy(desc(vendorAddresses.isPrimary), asc(vendorAddresses.sortOrder), asc(vendorAddresses.createdAt))
    .limit(1);
  return (await (lock ? s.for("update") : s))[0] ?? null;
}
export async function primaryBank(q: VendorQ, vendorId: string, lock = false) {
  const s = q
    .select()
    .from(vendorBankAccounts)
    .where(eq(vendorBankAccounts.vendorMasterId, vendorId))
    .orderBy(desc(vendorBankAccounts.isPrimary), asc(vendorBankAccounts.sortOrder), asc(vendorBankAccounts.createdAt))
    .limit(1);
  return (await (lock ? s.for("update") : s))[0] ?? null;
}

export interface InsertVendorOptions {
  actorId: string | null;
  source: VendorSource;
  vendorImportBatchId?: string | null;
  /** Tally Data Import's batch, for a vendor it adds. */
  importBatchId?: string | null;
  /** Tally Data Import's own name key, so its matching stays exactly as it was. */
  nameKey?: string;
}

/**
 * Save a new vendor, with a code from the series. Null when a vendor with the same name (ignoring case, spaces and
 * punctuation) is already saved: nothing is created twice.
 */
export async function insertVendor(q: VendorQ, input: VendorRecordInput, opts: InsertVendorOptions): Promise<{ id: string; code: string; name: string } | null> {
  const name = String(input.values.name ?? "").trim();
  if (!name) throw new Error("A vendor needs a name.");
  const code = await nextVendorCode(q);
  const own: Record<string, unknown> = {};
  for (const f of fieldsOf("vendor")) {
    if (f.key === "name") continue;
    const v = input.values[f.key];
    if (f.kind === "bool") own[f.column] = v !== false;
    else if (!blankValue(v)) own[f.column] = v;
  }
  const [row] = await q
    .insert(vendorMasterFull)
    .values({
      ...own,
      name,
      nameKey: opts.nameKey ?? vendorNameKey(name),
      code,
      tallyData: { ...(input.tallyData ?? {}) },
      asImported: { ...(input.asImported ?? {}) },
      createdById: opts.actorId,
      updatedById: opts.actorId,
      vendorImportBatchId: opts.vendorImportBatchId ?? null,
      importBatchId: opts.importBatchId ?? null,
    } as typeof vendorMasterFull.$inferInsert)
    .onConflictDoNothing({ target: vendorMasterFull.nameKey })
    .returning({ id: vendorMasterFull.id });
  if (!row) return null;

  const contact = columnsOf("contact", input.values);
  if (Object.keys(contact).length > 0) await q.insert(vendorContacts).values({ ...contact, vendorMasterId: row.id, isPrimary: true, sortOrder: 0 });
  const address = columnsOf("address", input.values);
  if (Object.keys(address).length > 0) await q.insert(vendorAddresses).values({ ...address, vendorMasterId: row.id, isPrimary: true, sortOrder: 0 });
  const bank = columnsOf("bank", input.values);
  if (Object.keys(bank).length > 0) {
    const [b] = await q
      .insert(vendorBankAccounts)
      .values({ ...bank, vendorMasterId: row.id, isPrimary: true, sortOrder: 0 })
      .returning();
    await recordBankEvent(q, { vendorId: row.id, vendorName: name, bankAccountId: b!.id, action: "added", oldValue: null, newValue: bankSnapshot(b!), source: opts.source, actorId: opts.actorId });
  }
  return { id: row.id, code, name };
}

/**
 * "Fill blank fields only": give a saved vendor the values it has no value for, and the other Tally fields it does not
 * have yet. Nothing saved is ever overwritten. Returns the labels of what was filled ([] when nothing was).
 */
export async function fillVendorBlanks(q: VendorQ, vendorId: string, input: VendorRecordInput, opts: { actorId: string | null; source: VendorSource }): Promise<string[]> {
  const [v] = await q.select().from(vendorMasterFull).where(eq(vendorMasterFull.id, vendorId)).for("update");
  if (!v) return [];
  const filled: string[] = [];
  const now = v as unknown as Record<string, unknown>;

  const own: Record<string, unknown> = {};
  for (const f of fieldsOf("vendor")) {
    if (f.key === "name" || f.kind === "bool") continue;
    const next = input.values[f.key];
    if (!blankValue(next) && blankValue(now[f.column])) {
      own[f.column] = next;
      filled.push(f.label);
    }
  }
  const tallyData = { ...(input.tallyData ?? {}), ...(v.tallyData ?? {}) };
  const addedTally = Object.keys(tallyData).length - Object.keys(v.tallyData ?? {}).length;
  if (addedTally > 0) {
    own.tallyData = tallyData;
    filled.push(`${addedTally} other Tally field${addedTally === 1 ? "" : "s"}`);
  }
  const asImported = { ...(input.asImported ?? {}), ...(v.asImported ?? {}) };
  if (Object.keys(asImported).length > Object.keys(v.asImported ?? {}).length) own.asImported = asImported;

  const fillChild = async (target: VendorTarget, current: Record<string, unknown> | null): Promise<{ set: Record<string, VendorValue>; labels: string[] }> => {
    const set: Record<string, VendorValue> = {};
    const labels: string[] = [];
    for (const f of fieldsOf(target)) {
      const next = input.values[f.key];
      if (!blankValue(next) && blankValue(current?.[f.column])) {
        set[f.column] = next ?? null;
        labels.push(f.label);
      }
    }
    return { set, labels };
  };

  const contact = await primaryContact(q, vendorId, true);
  const c = await fillChild("contact", contact);
  if (c.labels.length > 0) {
    if (contact) await q.update(vendorContacts).set(c.set).where(eq(vendorContacts.id, contact.id));
    else await q.insert(vendorContacts).values({ ...c.set, vendorMasterId: vendorId, isPrimary: true, sortOrder: 0 });
    filled.push(...c.labels);
  }
  const address = await primaryAddress(q, vendorId, true);
  const a = await fillChild("address", address);
  if (a.labels.length > 0) {
    if (address) await q.update(vendorAddresses).set(a.set).where(eq(vendorAddresses.id, address.id));
    else await q.insert(vendorAddresses).values({ ...a.set, vendorMasterId: vendorId, isPrimary: true, sortOrder: 0 });
    filled.push(...a.labels);
  }
  const bank = await primaryBank(q, vendorId, true);
  const b = await fillChild("bank", bank);
  if (b.labels.length > 0) {
    if (bank) {
      const [after] = await q.update(vendorBankAccounts).set(b.set).where(eq(vendorBankAccounts.id, bank.id)).returning();
      await recordBankEvent(q, { vendorId, vendorName: v.name, bankAccountId: bank.id, action: "changed", oldValue: bankSnapshot(bank), newValue: bankSnapshot(after!), source: opts.source, actorId: opts.actorId });
    } else {
      const [added] = await q.insert(vendorBankAccounts).values({ ...b.set, vendorMasterId: vendorId, isPrimary: true, sortOrder: 0 }).returning();
      await recordBankEvent(q, { vendorId, vendorName: v.name, bankAccountId: added!.id, action: "added", oldValue: null, newValue: bankSnapshot(added!), source: opts.source, actorId: opts.actorId });
    }
    filled.push(...b.labels);
  }

  if (filled.length > 0 || own.asImported) {
    await q
      .update(vendorMasterFull)
      .set({ ...own, updatedAt: new Date(), updatedById: opts.actorId } as Partial<typeof vendorMasterFull.$inferInsert>)
      .where(eq(vendorMasterFull.id, vendorId));
  }
  return filled;
}

/** Vendors that a document or an outstanding balance names: these can only be deactivated, never deleted. */
export async function vendorsInUse(q: VendorQ, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const list = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const rows = rowsOf<{ id: string }>(
    await q.execute(sql`
      select distinct vendor_master_id::text as id from tally_documents where vendor_master_id in (${list})
      union
      select distinct vendor_master_id::text as id from tally_outstanding_lines where vendor_master_id in (${list})`),
  );
  return new Set(rows.map((r) => r.id));
}
