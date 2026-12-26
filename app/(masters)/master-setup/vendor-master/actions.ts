"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { employees, lookupItems, vendorAddresses, vendorBankAccounts, vendorContacts, vendorDuplicateReviews, vendorImportBatches } from "@/db/schema";
import type { Employee } from "@/db/schema";
import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { rateLimitOrError } from "@/lib/rate-limit";
import { fmtDateTime } from "@/lib/dates";
import { MAX_GROUP_KEY, type DuplicateReview } from "@/lib/masters/customer-duplicates";
import { VENDOR_TALLY_HEADINGS } from "@/lib/vendors/tally-headings";
import { cleanCell } from "@/lib/vendors/vendor-clean";
import { NEEDS_0146, vendor0146, vendorMasterFull } from "@/lib/vendors/vendor-0146";
import {
  DEFAULT_GST_TYPES,
  MAIN_TALLY_HEADINGS,
  MAX_TALLY_VALUE,
  VENDOR_FIELD,
  VENDOR_FIELDS,
  canonicalValue,
  checkVendorValue,
  childFieldList,
  gstinNotExpected,
  headingOfKey,
  sameValue,
  showValue,
  type VendorField,
  type VendorTarget,
  type VendorValue,
} from "@/lib/vendors/vendor-fields";
import { VENDOR_IMPORT_MAX_ROWS, VENDOR_SERVER_MAX_ROWS, type SavedVendor, type VendorRowOutcome } from "@/lib/vendors/vendor-import-plan";
import { runVendorImportBatch } from "@/lib/vendors/vendor-import-run";
import { gstinKey, vendorDuplicateKey, vendorNameKey } from "@/lib/vendors/vendor-keys";
import { bankSnapshot, insertVendor, primaryAddress, primaryBank, primaryContact, recordBankEvent, vendorsInUse } from "@/lib/vendors/vendor-store";
import { customerGstinsAmong, getVendorDetail, listVendorMasterRows, type VendorDetail, type VendorMasterRow } from "@/lib/queries/vendor-master";

/**
 * Vendor Master's writes. Every one is for admins with the Forms module — checked here, on the server, not only by the
 * screen — and every one needs migration 0146. Bank account changes are recorded with who, when, the old value and the
 * new one (vendor_bank_account_events).
 */

export type Result = { ok: true } | { ok: false; error: string };
type Denied = { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

async function guard(kind: "write" | "read" = "write"): Promise<{ me: Employee } | { error: Denied }> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return { error: { ok: false, error: "Please sign in again." } };
  if (!me.isAdmin) return { error: { ok: false, error: "Only admins can add, change or import vendors." } };
  if (!(await canAccessModule("forms"))) return { error: { ok: false, error: "You don't have access to Forms." } };
  const limited = rateLimitOrError(me.id, kind);
  if (limited) return { error: limited };
  if (!(await vendor0146())) return { error: { ok: false, error: NEEDS_0146 } };
  return { me };
}

function zodError(err: unknown): string {
  const issues = (err as { issues?: { message: string }[] })?.issues;
  return issues?.[0]?.message ?? "Please check the values and try again.";
}

function isUnique(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function dbError(err: unknown): string {
  const e = err as { message?: string };
  return `Could not save: ${e?.message ?? String(err)}`;
}

function revalidateVendors(): void {
  revalidatePath("/master-setup/vendor-master");
  revalidatePath("/forms/vendor-master");
}

/** The GST Registration Type list (the same list the Customer Master uses), or the usual types when it is empty. */
async function gstTypes(): Promise<string[]> {
  const rows = await db
    .select({ label: lookupItems.label })
    .from(lookupItems)
    .where(and(eq(lookupItems.listKey, "gst_registration_type"), eq(lookupItems.isActive, true)))
    .orderBy(asc(lookupItems.sortOrder), asc(lookupItems.label));
  return rows.length > 0 ? rows.map((r) => r.label) : [...DEFAULT_GST_TYPES];
}

async function freshRow(id: string): Promise<VendorMasterRow | null> {
  return (await listVendorMasterRows({ ids: [id] }))[0] ?? null;
}

/* ── Bulk Import ─────────────────────────────────────────────────────────── */

const ContextInput = z.object({ gstins: z.array(z.string().max(20)).max(VENDOR_IMPORT_MAX_ROWS).default([]) });

export type VendorImportContext =
  | { ok: true; saved: SavedVendor[]; gstTypes: string[]; customerGstins: string[] }
  | { ok: false; error: string };

/** What the preview compares a file with: the vendors saved now, the GST type list, and which GSTINs customers have. */
export async function getVendorImportContext(input: unknown): Promise<VendorImportContext> {
  const g = await guard("read");
  if ("error" in g) return g.error;
  const parsed = ContextInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  try {
    const keys = [...new Set(parsed.data.gstins.map((x) => gstinKey(x)).filter((x): x is string => Boolean(x)))];
    const [saved, types, customerGstins] = await Promise.all([
      db.select({ id: vendorMasterFull.id, name: vendorMasterFull.name, code: vendorMasterFull.code, tallyGuid: vendorMasterFull.tallyGuid, gstin: vendorMasterFull.gstin }).from(vendorMasterFull),
      gstTypes(),
      customerGstinsAmong(keys),
    ]);
    return { ok: true, saved, gstTypes: types, customerGstins };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

const StartInput = z.object({
  fileName: z.string().trim().min(1).max(260),
  mode: z.enum(["skip", "fill"]),
  totalRows: z.number().int().min(1).max(VENDOR_IMPORT_MAX_ROWS),
});

export async function startVendorImport(input: unknown): Promise<{ ok: true; batchId: string } | { ok: false; error: string }> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = StartInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  try {
    const [b] = await db
      .insert(vendorImportBatches)
      .values({ fileName: parsed.data.fileName, mode: parsed.data.mode, totalRows: parsed.data.totalRows, createdById: g.me.id })
      .returning({ id: vendorImportBatches.id });
    return { ok: true, batchId: b!.id };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

const RowsInput = z.object({
  batchId: z.string().uuid(),
  rows: z
    .array(
      z.object({
        rowNo: z.number().int().min(1),
        cells: z.record(z.string().max(200), z.string().max(MAX_TALLY_VALUE * 2)),
      }),
    )
    .min(1)
    .max(VENDOR_SERVER_MAX_ROWS, `Send at most ${VENDOR_SERVER_MAX_ROWS} rows at a time.`),
});

/** One batch of rows. Cleaned and matched again here; see lib/vendors/vendor-import-run.ts. */
export async function importVendorRows(input: unknown): Promise<{ ok: true; outcomes: VendorRowOutcome[] } | { ok: false; error: string }> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = RowsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const known = new Set(VENDOR_TALLY_HEADINGS);
  for (const r of parsed.data.rows) {
    for (const h of Object.keys(r.cells)) if (!known.has(h)) return { ok: false, error: `"${h}" is not a template heading.` };
  }
  try {
    const [batch] = await db.select().from(vendorImportBatches).where(eq(vendorImportBatches.id, parsed.data.batchId));
    if (!batch) return { ok: false, error: "That import was not found. Start it again." };
    if (batch.completedAt) return { ok: false, error: "That import has finished. Start a new one." };
    if (batch.createdById !== g.me.id) return { ok: false, error: "That import was started by someone else." };
    const outcomes = await runVendorImportBatch({ batchId: batch.id, mode: batch.mode, rows: parsed.data.rows, actorId: g.me.id, gstTypes: await gstTypes() });
    return { ok: true, outcomes };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

export async function finishVendorImport(batchId: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(batchId)) return { ok: false, error: "That import was not found." };
  try {
    await db
      .update(vendorImportBatches)
      .set({ completedAt: new Date() })
      .where(and(eq(vendorImportBatches.id, batchId), eq(vendorImportBatches.createdById, g.me.id), isNull(vendorImportBatches.completedAt)));
    revalidateVendors();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

/* ── New vendor ──────────────────────────────────────────────────────────── */

const Scalar = z.union([z.string().max(MAX_TALLY_VALUE), z.boolean(), z.number(), z.null()]);

const CreateInput = z.object({
  values: z.record(z.string(), Scalar),
  /** Set once the person has seen which vendor already has this GSTIN and still wants to save. */
  confirmGstin: z.boolean().default(false),
});

export type CreateVendorResult =
  | { ok: true; id: string; code: string; row: VendorMasterRow | null }
  | { ok: false; error: string; field?: string; gstinOwners?: { name: string; code: string | null }[] };

/**
 * A new vendor, with a code from the series. Only Vendor name is required — and a GSTIN, unless the GST Registration
 * Type is Unregistered or Consumer. A GSTIN another vendor has is saved only once the person has confirmed it.
 */
export async function createVendor(input: unknown): Promise<CreateVendorResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = CreateInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };

  const types = await gstTypes();
  const values: Record<string, VendorValue> = {};
  for (const f of VENDOR_FIELDS) {
    if (f.readOnly) continue;
    values[f.key] = f.kind === "bool" ? true : canonicalValue(f, parsed.data.values[f.key] as never);
  }
  for (const key of Object.keys(parsed.data.values)) {
    const f = VENDOR_FIELD.get(key);
    if (!f || f.readOnly) return { ok: false, error: `${key} cannot be set here.` };
  }
  for (const f of VENDOR_FIELDS) {
    if (f.readOnly || f.kind === "bool") continue;
    const err = checkVendorValue(f, values[f.key] ?? null, { country: (values.country as string | null) ?? null, gstTypes: types });
    if (err) return { ok: false, error: err, field: f.key };
  }
  if (!values.gstin && !gstinNotExpected(values.gstRegistrationType as string | null)) {
    return { ok: false, error: "GSTIN is required, unless the GST Registration Type is Unregistered or Consumer.", field: "gstin" };
  }

  try {
    const name = String(values.name);
    const [same] = await db.select({ name: vendorMasterFull.name, code: vendorMasterFull.code }).from(vendorMasterFull).where(eq(vendorMasterFull.nameKey, vendorNameKey(name)));
    if (same) return { ok: false, field: "name", error: `${same.name}${same.code ? ` (${same.code})` : ""} is already saved with this name.` };
    const key = gstinKey(values.gstin as string | null);
    if (key && !parsed.data.confirmGstin) {
      const owners = await db
        .select({ name: vendorMasterFull.name, code: vendorMasterFull.code })
        .from(vendorMasterFull)
        .where(sql`upper(regexp_replace(${vendorMasterFull.gstin}, '\\s+', '', 'g')) = ${key}`);
      if (owners.length > 0) {
        return {
          ok: false,
          field: "gstin",
          gstinOwners: owners,
          error: `GSTIN ${key} is already on ${owners.map((o) => (o.code ? `${o.name} (${o.code})` : o.name)).join(", ")}. Save anyway?`,
        };
      }
    }
    const made = await db.transaction((tx) => insertVendor(tx, { values }, { actorId: g.me.id, source: "edit" }));
    if (!made) return { ok: false, field: "name", error: "A vendor with this name was saved a moment ago." };
    revalidateVendors();
    return { ok: true, id: made.id, code: made.code, row: await freshRow(made.id) };
  } catch (err) {
    if (isUnique(err)) return { ok: false, error: "A vendor with this name or code is already saved." };
    return { ok: false, error: dbError(err) };
  }
}

/* ── Save only what changed ──────────────────────────────────────────────── */

const SaveInput = z.object({
  id: z.string().uuid("Invalid id."),
  changes: z.record(z.string(), Scalar),
  base: z.record(z.string(), Scalar).default({}),
});

export type SaveVendorResult =
  | { ok: true; row: VendorMasterRow | null; saved: string[]; warnings: string[] }
  | { ok: false; error: string; field?: string; conflict?: boolean; row?: VendorMasterRow | null };

class GoneError extends Error {}
class FieldError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}
class EditConflict extends Error {
  constructor(
    readonly fields: { label: string; now: VendorValue }[],
    readonly by: string | null,
    readonly at: Date,
  ) {
    super("conflict");
  }
}

/** A key a save may name: a main field (not Tally ID), or one of the other Tally fields ("tally:" + heading). */
type EditKey = { kind: "field"; key: string; label: string; field: VendorField } | { kind: "tally"; key: string; label: string; heading: string };

function editKey(key: string): EditKey | null {
  const heading = headingOfKey(key);
  if (heading !== null) {
    if (!VENDOR_TALLY_HEADINGS.includes(heading) || MAIN_TALLY_HEADINGS.has(heading)) return null;
    return { kind: "tally", key, label: heading, heading };
  }
  const field = VENDOR_FIELD.get(key);
  if (!field || field.readOnly) return null;
  return { kind: "field", key, label: field.label, field };
}

function tallyValue(raw: unknown): string | null {
  const t = cleanCell(raw);
  return t === "" ? null : t;
}

const canonicalOf = (k: EditKey, raw: unknown): VendorValue => (k.kind === "tally" ? tallyValue(raw) : canonicalValue(k.field, raw as never));

/**
 * Save the fields of one vendor that changed — and only those. Every vendor screen saves through this: a Table cell,
 * the Edit dialog, a Grid row, a Tally field in Vendor details. Each sends the fields it changed and the value each had
 * when it loaded them (`base`); a field someone else changed meanwhile is refused with who and when, nothing of that
 * save is kept, and the fresh row comes back. Contact, address and bank fields write the primary one, creating it when
 * the vendor has none. A bank change is recorded.
 */
export async function saveVendorChanges(input: unknown): Promise<SaveVendorResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = SaveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const { id, changes, base } = parsed.data;

  const keys: EditKey[] = [];
  for (const key of Object.keys(changes)) {
    const k = editKey(key);
    if (!k) return { ok: false, error: `${key} cannot be edited here.` };
    keys.push(k);
  }
  const wanted = new Map(keys.map((k) => [k.key, canonicalOf(k, changes[k.key])]));
  const types = await gstTypes();
  for (const k of keys) {
    const v = wanted.get(k.key) ?? null;
    if (k.kind === "tally") {
      if (typeof v === "string" && v.length > MAX_TALLY_VALUE) return { ok: false, error: `${k.label} must be ${MAX_TALLY_VALUE} characters or fewer.`, field: k.key };
      continue;
    }
    if (k.field.format === "pin") continue;
    const err = checkVendorValue(k.field, v, { gstTypes: types });
    if (err) return { ok: false, error: err, field: k.key };
  }

  let saved: string[] = [];
  try {
    await db.transaction(async (tx) => {
      const [v] = await tx.select().from(vendorMasterFull).where(eq(vendorMasterFull.id, id)).for("update");
      if (!v) throw new GoneError();
      const contact = await primaryContact(tx, id, true);
      const address = await primaryAddress(tx, id, true);
      const bank = await primaryBank(tx, id, true);
      const rec: Record<VendorTarget, Record<string, unknown> | null> = { vendor: v as unknown as Record<string, unknown>, contact, address, bank };

      const rawNow = (k: EditKey): unknown => (k.kind === "tally" ? (v.tallyData?.[k.heading] ?? null) : (rec[k.field.target]?.[k.field.column] ?? null));
      const now = (k: EditKey) => canonicalOf(k, rawNow(k));

      const country = (wanted.has("country") ? wanted.get("country") : address?.country) ?? null;
      for (const k of keys) {
        if (k.kind !== "field" || k.field.format !== "pin") continue;
        const err = checkVendorValue(k.field, wanted.get(k.key) ?? null, { country: country as string | null });
        if (err) throw new FieldError(k.key, err);
      }

      const conflicts = keys
        .filter((k) => k.key in base)
        .map((k) => ({ k, current: now(k) }))
        .filter(({ k, current }) => !sameValue(current, canonicalOf(k, base[k.key])) && !sameValue(current, wanted.get(k.key) ?? null));
      if (conflicts.length > 0) {
        let by: string | null = null;
        if (v.updatedById) {
          const [e] = await tx.select({ name: employees.name }).from(employees).where(eq(employees.id, v.updatedById));
          by = e?.name ?? null;
        }
        throw new EditConflict(
          conflicts.map(({ k, current }) => ({ label: k.label, now: current })),
          by,
          v.updatedAt,
        );
      }

      const changed = keys.filter((k) => !sameValue(now(k), wanted.get(k.key) ?? null));
      if (changed.length === 0) return;
      saved = changed.map((k) => k.label);

      const patch: Record<string, unknown> = {};
      const sets: Record<"contact" | "address" | "bank", Record<string, VendorValue>> = { contact: {}, address: {}, bank: {} };
      let tallyData: Record<string, string> | null = null;
      for (const k of changed) {
        const value = wanted.get(k.key) ?? null;
        if (k.kind === "tally") {
          tallyData ??= { ...(v.tallyData ?? {}) };
          if (value === null) delete tallyData[k.heading];
          else tallyData[k.heading] = String(value);
          continue;
        }
        if (k.field.target === "vendor") {
          patch[k.field.column] = k.field.kind === "bool" ? value === true : value;
          if (k.field.key === "name") patch.nameKey = vendorNameKey(String(value));
        } else {
          sets[k.field.target][k.field.column] = value;
        }
      }
      if (tallyData) patch.tallyData = tallyData;

      if (Object.keys(sets.contact).length > 0) {
        if (contact) await tx.update(vendorContacts).set(sets.contact).where(eq(vendorContacts.id, contact.id));
        else if (Object.values(sets.contact).some((x) => x !== null)) await tx.insert(vendorContacts).values({ ...sets.contact, vendorMasterId: id, isPrimary: true, sortOrder: 0 });
      }
      if (Object.keys(sets.address).length > 0) {
        if (address) await tx.update(vendorAddresses).set(sets.address).where(eq(vendorAddresses.id, address.id));
        else if (Object.values(sets.address).some((x) => x !== null)) await tx.insert(vendorAddresses).values({ ...sets.address, vendorMasterId: id, isPrimary: true, sortOrder: 0 });
      }
      if (Object.keys(sets.bank).length > 0) {
        if (bank) {
          const [after] = await tx.update(vendorBankAccounts).set(sets.bank).where(eq(vendorBankAccounts.id, bank.id)).returning();
          await recordBankEvent(tx, { vendorId: id, vendorName: v.name, bankAccountId: bank.id, action: "changed", oldValue: bankSnapshot(bank), newValue: bankSnapshot(after!), source: "edit", actorId: g.me.id });
        } else if (Object.values(sets.bank).some((x) => x !== null)) {
          const [added] = await tx.insert(vendorBankAccounts).values({ ...sets.bank, vendorMasterId: id, isPrimary: true, sortOrder: 0 }).returning();
          await recordBankEvent(tx, { vendorId: id, vendorName: v.name, bankAccountId: added!.id, action: "added", oldValue: null, newValue: bankSnapshot(added!), source: "edit", actorId: g.me.id });
        }
      }
      patch.updatedAt = new Date();
      patch.updatedById = g.me.id;
      await tx.update(vendorMasterFull).set(patch as Partial<typeof vendorMasterFull.$inferInsert>).where(eq(vendorMasterFull.id, id));
    });
  } catch (err) {
    if (err instanceof GoneError) return { ok: false, error: "That vendor is no longer in the Vendor Master." };
    if (err instanceof FieldError) return { ok: false, error: err.message, field: err.field };
    if (err instanceof EditConflict) {
      const what = err.fields.map((x) => `${x.label} (now ${showValue(x.now)})`).join(", ");
      return {
        ok: false,
        conflict: true,
        row: await freshRow(id).catch(() => null),
        error: `${err.by ?? "Someone else"} changed ${what} at ${fmtDateTime(err.at)}, while you were editing. Your change was not saved and the row now shows theirs; edit it again to replace it.`,
      };
    }
    if (isUnique(err)) return { ok: false, error: "Another vendor already has this name.", field: "name" };
    return { ok: false, error: dbError(err) };
  }

  if (saved.length > 0) revalidateVendors();
  const warnings: string[] = [];
  const gstin = wanted.get("gstin");
  if (saved.includes("GSTIN") && typeof gstin === "string") {
    const others = await db
      .select({ name: vendorMasterFull.name, code: vendorMasterFull.code })
      .from(vendorMasterFull)
      .where(and(ne(vendorMasterFull.id, id), sql`upper(regexp_replace(${vendorMasterFull.gstin}, '\\s+', '', 'g')) = ${gstin}`));
    for (const o of others) warnings.push(`GSTIN ${gstin} is also on ${o.name}${o.code ? ` (${o.code})` : ""}.`);
  }
  return { ok: true, row: await freshRow(id), saved, warnings };
}

/* ── Contacts, addresses and bank accounts, one by one ──────────────────── */



const ChildInput = z.object({
  vendorId: z.string().uuid(),
  kind: z.enum(["contact", "address", "bank"]),
  /** Null: add a new one. */
  id: z.string().uuid().nullable(),
  changes: z.record(z.string(), Scalar),
  base: z.record(z.string(), Scalar).default({}),
  makePrimary: z.boolean().default(false),
});

export type VendorDetailResult = { ok: true; detail: VendorDetail } | { ok: false; error: string; field?: string; conflict?: boolean };

const CHILD_TABLE = { contact: vendorContacts, address: vendorAddresses, bank: vendorBankAccounts } as const;
const CHILD_NOUN = { contact: "contact", address: "address", bank: "bank account" } as const;

/** Add or change one contact, address or bank account; or make it the primary one. */
export async function saveVendorChild(input: unknown): Promise<VendorDetailResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = ChildInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const { vendorId, kind, id, changes, base, makePrimary } = parsed.data;
  const fields = childFieldList(kind);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const wanted = new Map<string, VendorValue>();
  for (const [key, raw] of Object.entries(changes)) {
    const f = byKey.get(key);
    if (!f) return { ok: false, error: `${key} cannot be edited here.` };
    wanted.set(key, canonicalValue(f, raw as never));
  }

  try {
    await db.transaction(async (tx) => {
      const [v] = await tx.select({ id: vendorMasterFull.id, name: vendorMasterFull.name, updatedAt: vendorMasterFull.updatedAt, updatedById: vendorMasterFull.updatedById }).from(vendorMasterFull).where(eq(vendorMasterFull.id, vendorId)).for("update");
      if (!v) throw new GoneError();
      const table = CHILD_TABLE[kind];
      const all = (await tx.select().from(table).where(eq(table.vendorMasterId, vendorId)).orderBy(desc(table.isPrimary), asc(table.sortOrder), asc(table.createdAt))) as Record<string, unknown>[];
      const current = id ? (all.find((r) => r.id === id) ?? null) : null;
      if (id && !current) throw new GoneError();

      const country = (wanted.has("country") ? wanted.get("country") : (current?.country as string | null | undefined)) ?? null;
      for (const [key, value] of wanted) {
        const err = checkVendorValue(byKey.get(key)!, value, { country: country as string | null });
        if (err) throw new FieldError(key, err);
      }
      const now = (f: VendorField) => canonicalValue(f, (current?.[f.column] ?? null) as never);
      if (current) {
        const conflicts = [...wanted.keys()]
          .filter((k) => k in base)
          .map((k) => byKey.get(k)!)
          .filter((f) => !sameValue(now(f), canonicalValue(f, base[f.key] as never)) && !sameValue(now(f), wanted.get(f.key) ?? null));
        if (conflicts.length > 0) {
          let by: string | null = null;
          if (v.updatedById) by = (await tx.select({ name: employees.name }).from(employees).where(eq(employees.id, v.updatedById)))[0]?.name ?? null;
          throw new EditConflict(
            conflicts.map((f) => ({ label: f.label, now: now(f) })),
            by,
            v.updatedAt,
          );
        }
      }

      const set: Record<string, VendorValue | boolean> = {};
      for (const [key, value] of wanted) {
        const f = byKey.get(key)!;
        if (!current || !sameValue(now(f), value)) set[f.column] = value;
      }
      const primary = makePrimary || all.length === 0;
      if (!current) {
        const filled = fields.some((f) => (wanted.get(f.key) ?? null) !== null);
        if (!filled) throw new FieldError("", `Fill in at least one field of the ${CHILD_NOUN[kind]}.`);
      } else if (fields.every((f) => (wanted.has(f.key) ? wanted.get(f.key) : now(f)) === null)) {
        throw new FieldError("", `A ${CHILD_NOUN[kind]} cannot be left with every field blank. Remove it instead.`);
      }
      if (primary) {
        await tx.update(table).set({ isPrimary: false }).where(and(eq(table.vendorMasterId, vendorId), current ? ne(table.id, current.id as string) : sql`true`));
        set.isPrimary = true;
      }
      if (Object.keys(set).length === 0) return;

      let before: Record<string, unknown> | null = current;
      let after: Record<string, unknown> | undefined;
      if (current) {
        [after] = (await tx.update(table).set(set).where(eq(table.id, current.id as string)).returning()) as Record<string, unknown>[];
      } else {
        const sortOrder = all.reduce((m, r) => Math.max(m, Number(r.sortOrder ?? 0)), -1) + 1;
        [after] = (await tx.insert(table).values({ ...set, vendorMasterId: vendorId, sortOrder } as never).returning()) as Record<string, unknown>[];
        before = null;
      }
      if (kind === "bank") {
        const bankFieldsChanged = Object.keys(set).some((c) => c !== "isPrimary") || !current;
        if (bankFieldsChanged || primary) {
          await recordBankEvent(tx, {
            vendorId,
            vendorName: v.name,
            bankAccountId: after!.id as string,
            action: before ? "changed" : "added",
            oldValue: before ? bankSnapshot(before) : null,
            newValue: bankSnapshot(after!),
            source: "edit",
            actorId: g.me.id,
          });
        }
      }
      await tx.update(vendorMasterFull).set({ updatedAt: new Date(), updatedById: g.me.id }).where(eq(vendorMasterFull.id, vendorId));
    });
  } catch (err) {
    if (err instanceof GoneError) return { ok: false, error: `That ${CHILD_NOUN[kind]} or vendor is no longer saved. Refresh the page.` };
    if (err instanceof FieldError) return { ok: false, error: err.message, field: err.field || undefined };
    if (err instanceof EditConflict) {
      const what = err.fields.map((x) => `${x.label} (now ${showValue(x.now)})`).join(", ");
      return {
        ok: false,
        conflict: true,
        error: `${err.by ?? "Someone else"} changed ${what} at ${fmtDateTime(err.at)}, while you were editing. Your change was not saved; the ${CHILD_NOUN[kind]} now shows theirs.`,
      };
    }
    return { ok: false, error: dbError(err) };
  }
  revalidateVendors();
  const detail = await getVendorDetail(vendorId);
  return detail ? { ok: true, detail } : { ok: false, error: "That vendor is no longer saved." };
}

const RemoveChildInput = z.object({ vendorId: z.string().uuid(), kind: z.enum(["contact", "address", "bank"]), id: z.string().uuid() });

export async function removeVendorChild(input: unknown): Promise<VendorDetailResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = RemoveChildInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const { vendorId, kind, id } = parsed.data;
  try {
    await db.transaction(async (tx) => {
      const [v] = await tx.select({ name: vendorMasterFull.name }).from(vendorMasterFull).where(eq(vendorMasterFull.id, vendorId)).for("update");
      if (!v) throw new GoneError();
      const table = CHILD_TABLE[kind];
      const [gone] = (await tx.delete(table).where(and(eq(table.id, id), eq(table.vendorMasterId, vendorId))).returning()) as Record<string, unknown>[];
      if (!gone) throw new GoneError();
      if (kind === "bank") {
        await recordBankEvent(tx, { vendorId, vendorName: v.name, bankAccountId: id, action: "removed", oldValue: bankSnapshot(gone), newValue: null, source: "edit", actorId: g.me.id });
      }
      await tx.update(vendorMasterFull).set({ updatedAt: new Date(), updatedById: g.me.id }).where(eq(vendorMasterFull.id, vendorId));
    });
  } catch (err) {
    if (err instanceof GoneError) return { ok: false, error: `That ${CHILD_NOUN[kind]} was already removed. Refresh the page.` };
    return { ok: false, error: dbError(err) };
  }
  revalidateVendors();
  const detail = await getVendorDetail(vendorId);
  return detail ? { ok: true, detail } : { ok: false, error: "That vendor is no longer saved." };
}

/* ── Details, activate, delete ───────────────────────────────────────────── */

export async function getVendorDetails(id: unknown): Promise<VendorDetailResult> {
  const g = await guard("read");
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "That vendor was not found." };
  try {
    const detail = await getVendorDetail(id);
    return detail ? { ok: true, detail } : { ok: false, error: "That vendor is no longer saved." };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

/**
 * Vendor details for the view-only screen at /forms/vendor-master: any Forms user, nothing to change, bank account
 * numbers hidden but for their last four characters, and no bank history.
 */
export async function viewVendorDetails(id: unknown): Promise<VendorDetailResult> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return { ok: false, error: "Please sign in again." };
  if (!(await canAccessModule("forms"))) return { ok: false, error: "You don't have access to Forms." };
  const limited = rateLimitOrError(me.id, "read");
  if (limited) return limited;
  if (!isUuid(id)) return { ok: false, error: "That vendor was not found." };
  if (!(await vendor0146())) return { ok: false, error: NEEDS_0146 };
  try {
    const detail = await getVendorDetail(id, { maskBank: true });
    return detail ? { ok: true, detail } : { ok: false, error: "That vendor is no longer saved." };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

const IdsInput = z.array(z.string().uuid()).min(1, "Pick at least one vendor.").max(1000, "Pick at most 1,000 vendors at a time.");

export async function setVendorsActive(input: unknown): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = z.object({ ids: IdsInput, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  try {
    const done = await db
      .update(vendorMasterFull)
      .set({ isActive: parsed.data.active, updatedAt: new Date(), updatedById: g.me.id })
      .where(and(inArray(vendorMasterFull.id, parsed.data.ids), ne(vendorMasterFull.isActive, parsed.data.active)))
      .returning({ id: vendorMasterFull.id });
    revalidateVendors();
    return { ok: true, count: done.length };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

/**
 * Delete vendors that nothing uses. A vendor that a document or an outstanding balance names can only be deactivated:
 * if any picked vendor is in use, nothing is deleted and they are named. Bank accounts that go with a vendor are
 * recorded as removed.
 */
export async function deleteVendors(input: unknown): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = IdsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const ids = [...new Set(parsed.data)];
  try {
    const count = await db.transaction(async (tx) => {
      const rows = await tx.select({ id: vendorMasterFull.id, name: vendorMasterFull.name }).from(vendorMasterFull).where(inArray(vendorMasterFull.id, ids)).for("update");
      const used = await vendorsInUse(tx, rows.map((r) => r.id));
      if (used.size > 0) {
        const names = rows.filter((r) => used.has(r.id)).map((r) => r.name);
        throw new FieldError(
          "",
          `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} ${names.length === 1 ? "is" : "are"} used by documents or balances and can only be deactivated. Nothing was deleted.`,
        );
      }
      const names = new Map(rows.map((r) => [r.id, r.name]));
      const banks = rows.length > 0 ? await tx.select().from(vendorBankAccounts).where(inArray(vendorBankAccounts.vendorMasterId, rows.map((r) => r.id))) : [];
      for (const b of banks) {
        await recordBankEvent(tx, { vendorId: b.vendorMasterId, vendorName: names.get(b.vendorMasterId) ?? "", bankAccountId: b.id, action: "removed", oldValue: bankSnapshot(b), newValue: null, source: "edit", actorId: g.me.id });
      }
      if (rows.length === 0) return 0;
      const gone = await tx.delete(vendorMasterFull).where(inArray(vendorMasterFull.id, rows.map((r) => r.id))).returning({ id: vendorMasterFull.id });
      return gone.length;
    });
    revalidateVendors();
    return { ok: true, count };
  } catch (err) {
    if (err instanceof FieldError) return { ok: false, error: err.message };
    return { ok: false, error: dbError(err) };
  }
}

/* ── Not a duplicate ─────────────────────────────────────────────────────── */

const MarkInput = z.object({
  kind: z.enum(["gstin", "name"]),
  memberIds: z.array(z.string().uuid()).min(2, "Pick at least two vendors.").max(500, "A group of more than 500 vendors cannot be marked at once."),
});

export type VendorReviewResult = { ok: true; review: DuplicateReview } | { ok: false; error: string };

/** These vendors share a GSTIN, or a name, and are different vendors all the same. Changes no vendor. */
export async function markVendorNotDuplicate(input: unknown): Promise<VendorReviewResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const parsed = MarkInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const { kind } = parsed.data;
  const memberIds = [...new Set(parsed.data.memberIds)];
  if (memberIds.length < 2) return { ok: false, error: "Pick at least two vendors." };
  try {
    const rows = await db.select({ id: vendorMasterFull.id, name: vendorMasterFull.name, gstin: vendorMasterFull.gstin }).from(vendorMasterFull).where(inArray(vendorMasterFull.id, memberIds));
    if (rows.length !== memberIds.length) return { ok: false, error: "Some of these vendors are no longer saved. Refresh the page." };
    const keys = new Set(rows.map((r) => vendorDuplicateKey(kind, r)));
    const [key] = [...keys];
    if (keys.size !== 1 || !key) return { ok: false, error: `These vendors no longer share ${kind === "gstin" ? "a GSTIN" : "a name"}. Refresh the page.` };
    if (key.length > MAX_GROUP_KEY) return { ok: false, error: "That name is too long to mark." };
    const [saved] = await db
      .insert(vendorDuplicateReviews)
      .values({ kind, groupKey: key, memberIds, markedById: g.me.id })
      .returning({ id: vendorDuplicateReviews.id, markedAt: vendorDuplicateReviews.markedAt });
    revalidateVendors();
    return { ok: true, review: { id: saved!.id, kind, groupKey: key, memberIds, markedByName: g.me.name, markedAt: saved!.markedAt.toISOString() } };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}

/** Undo a "Not a duplicate": the group is flagged again. The mark is kept, with who undid it and when. */
export async function undoVendorNotDuplicate(reviewId: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(reviewId)) return { ok: false, error: "That mark was not found." };
  try {
    const done = await db
      .update(vendorDuplicateReviews)
      .set({ undoneAt: new Date(), undoneById: g.me.id })
      .where(and(eq(vendorDuplicateReviews.id, reviewId), isNull(vendorDuplicateReviews.undoneAt)))
      .returning({ id: vendorDuplicateReviews.id });
    if (done.length === 0) return { ok: false, error: "That was already undone. Refresh the page." };
    revalidateVendors();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: dbError(err) };
  }
}
