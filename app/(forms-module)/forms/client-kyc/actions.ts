"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  customerAddresses,
  customerBankAccounts,
  customerContacts,
  customerDuplicateReviews,
  customerMasters,
  customerProductMap,
  departments,
  designations,
  documents,
  employees,
  documentEvents,
  lookupItems,
  products,
  settingsEvents,
} from "@/db/schema";
import type { Employee } from "@/db/schema";
import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { rateLimitOrError } from "@/lib/rate-limit";
import { getSupabaseAdmin, DOCUMENTS_BUCKET } from "@/lib/supabase/admin";
import {
  ClientKycAddressSchema,
  ClientKycBankAccountSchema,
  ClientKycContactSchema,
  ClientKycSchema,
  ClientMasterEditSchema,
} from "@/lib/validators/client-kyc";
import { nextCustomerCodes } from "@/app/(masters-module)/masters/actions";
import {
  kycAddressRows,
  kycBankRows,
  kycColumnValues,
  kycContactRows,
  kycProductRows,
  type KycValues,
} from "@/lib/forms/client-kyc-rows";
import {
  listClientBulkOptions,
  type ClientBulkRosters,
} from "@/lib/queries/client-bulk-options";
import { missingKycFields } from "@/lib/masters/kyc-completeness";
import { setCustomerDormancy, type DormancyResult } from "@/lib/masters/dormancy-store";
import { recordCreditLimitChange } from "@/lib/masters/credit-limit";
import { activeChangeAuditRow } from "@/lib/masters/customer-manage";
import { ONLY_ADMINS_ACTIVE } from "@/lib/masters/customer-manage-shared";
import {
  IMPORT_MAX_ROWS,
  IMPORT_SERVER_MAX_ROWS,
  type ExistingMatch,
  type GstinOwner,
  type RowOutcome,
} from "@/lib/forms/client-import-plan";
import { runClientImportBatch } from "@/lib/forms/client-import-run";
import { customer0145, customerMasterEditor } from "@/lib/masters/customer-0145";
import {
  EDIT_FIELD,
  canonical,
  checkValue,
  sameValue,
  showValue,
  type CustomerEditField,
  type EditValue,
} from "@/lib/masters/customer-edit";
import { listClientMasterRows, type ClientMasterRow } from "@/lib/queries/client-kyc";
import { fmtDateTime } from "@/lib/dates";
import { companyKey, gstinKey } from "@/lib/masters/customer-keys";
import { duplicateKey, MAX_GROUP_KEY, type DuplicateReview } from "@/lib/masters/customer-duplicates";
import { isPlausibleGstin } from "@/lib/masters/gstin";
import { lookupGstin, type GstinDetails } from "@/lib/gst";
import type { LookupListKey } from "@/db/enums";

export type Result = { ok: true; id?: string } | { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

/**
 * Thrown when a re-save names a record that is no longer a draft.
 *
 * A sentinel rather than a plain string result because it has to abort the
 * transaction — returning early would leave the children already deleted.
 */
class NotADraftError extends Error {}

/**
 * The Forms module (Admin → Access), matching the Forms layout on the read
 * path. Server actions aren't covered by a layout guard, so this check is what
 * actually protects the write path.
 */
type Denied = { ok: false; error: string };
async function guard(): Promise<{ me: Employee } | { error: Denied }> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return { error: { ok: false, error: "Please sign in again." } };
  if (!(await canAccessModule("forms"))) {
    return { error: { ok: false, error: "You don't have access to Forms." } };
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return { error: limited };
  return { me };
}

function zodError(err: unknown): string {
  const issues = (err as { issues?: { message: string }[] })?.issues;
  return issues?.[0]?.message ?? "Please check the values and try again.";
}

function dbError(err: unknown, label: string): string {
  const e = err as { code?: string; message?: string; cause?: { code?: string } };
  if (e?.code === "23505" || e?.cause?.code === "23505") return `That ${label} is already in use.`;
  return `Could not save: ${e?.message ?? String(err)}`;
}

function revalidateKyc(): void {
  revalidatePath("/forms/client-kyc/new");
  revalidatePath("/forms/client-kyc/drafts");
  revalidatePath("/forms/client-kyc/clients");
  revalidatePath("/forms/client-kyc/credit-limit");
  revalidatePath("/forms/client-kyc/recycle-bin");
  revalidatePath("/masters/customers");
  revalidatePath("/master-setup/customer-master");
  revalidatePath("/master-setup/libraries");
}

/* ── Save the whole form ─────────────────────────────────────────────────── */

/** The transaction handle `db.transaction` hands its callback. */
type KycTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Replace a record's contacts, addresses, bank accounts and product links.
 *
 * Delete-then-insert rather than a diff: the form posts the complete set on
 * every write and its rows carry no stable identity, so a diff has nothing to
 * match on — and only a full replace can express "this contact was removed".
 * Safe to call on a brand-new row, where the deletes simply match nothing.
 *
 * The rows themselves come from lib/forms/client-kyc-rows.ts, which the bulk
 * import builds its rows with too.
 */
async function replaceKycChildren(tx: KycTx, id: string, v: KycValues): Promise<void> {
  await tx.delete(customerContacts).where(eq(customerContacts.customerMasterId, id));
  await tx.delete(customerAddresses).where(eq(customerAddresses.customerMasterId, id));
  await tx.delete(customerBankAccounts).where(eq(customerBankAccounts.customerMasterId, id));
  await tx.delete(customerProductMap).where(eq(customerProductMap.customerId, id));

  const contacts = kycContactRows(id, v);
  if (contacts.length > 0) await tx.insert(customerContacts).values(contacts);

  const addresses = kycAddressRows(id, v);
  if (addresses.length > 0) await tx.insert(customerAddresses).values(addresses);

  const banks = kycBankRows(id, v);
  if (banks.length > 0) await tx.insert(customerBankAccounts).values(banks);

  const productLinks = kycProductRows(id, v);
  if (productLinks.length > 0) await tx.insert(customerProductMap).values(productLinks);
}

export async function saveClientKyc(
  input: unknown,
): Promise<Result & { customerMasterId?: string; draft?: boolean; missing?: string[] }> {
  const g = await guard();
  if ("error" in g) return g.error;

  const parsed = ClientKycSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const v = parsed.data;
  const creditLimit = v.creditLimit === null ? null : String(v.creditLimit);

  try {
    const customerMasterId = await db.transaction(async (tx) => {
      // Anything still missing a requirement is a draft, not a client. The
      // rule lives in one place (lib/masters/kyc-completeness.ts) so the
      // Draft page can list the very same gaps back to the user instead of
      // just saying "incomplete".
      const missing = missingKycFields({
        name: v.name,
        gstin: v.gstin,
        panNo: v.panNo,
        salesRepId: v.salesRepId,
        contacts: v.contacts,
        addresses: v.addresses,
      });
      const isDraft = missing.length > 0;

      const shared = kycColumnValues(v, creditLimit);

      let id: string;

      if (v.id) {
        // Re-saving a restored draft. Scoped to kyc_stage = 'draft' so this
        // can never overwrite a live Client Master record: if the row was
        // finished or recycled in another tab while this form sat open, the
        // update matches nothing and we say so rather than silently doing
        // the wrong thing.
        const [row] = await tx
          .update(customerMasters)
          .set({
            ...shared,
            kycStage: isDraft ? "draft" : "complete",
            // Still short of the bar, so the 7-day clock restarts — the
            // record is being actively worked on, which is exactly the case
            // migration 0096 kept this column separate from updated_at for.
            draftSince: isDraft ? new Date() : null,
            recycledAt: null,
            // Saving ends the checkout: the record goes back to the Draft
            // list, or on to the Client Master.
            editingSince: null,
            updatedAt: new Date(),
          })
          .where(and(eq(customerMasters.id, v.id), eq(customerMasters.kycStage, "draft")))
          .returning({ id: customerMasters.id });
        if (!row) throw new NotADraftError();
        id = row.id;

      } else {
        const [code] = await nextCustomerCodes(1);
        const [row] = await tx
          .insert(customerMasters)
          .values({
            ...shared,
            code,
            kycStage: isDraft ? "draft" : "complete",
            // Starts the 7-day clock. Only set for drafts, so a complete
            // record carries no stale expiry date if it is ever re-opened.
            draftSince: isDraft ? new Date() : null,
            createdById: g.me.id,
          })
          .returning({ id: customerMasters.id });
        id = row!.id;
      }

      await replaceKycChildren(tx, id, v);

      return { id, isDraft, missing };
    });

    revalidateKyc();
    return {
      ok: true,
      id: customerMasterId.id,
      customerMasterId: customerMasterId.id,
      draft: customerMasterId.isDraft,
      missing: customerMasterId.missing,
    };
  } catch (err) {
    if (err instanceof NotADraftError) {
      return {
        ok: false,
        error: "That draft was finished or removed elsewhere. Reload the Draft list to see where it went.",
      };
    }
    return { ok: false, error: dbError(err, "customer code") };
  }
}

/* ── Inline "+Add" for the form's dropdowns ──────────────────────────────── */

/**
 * Adds one option to a Client KYC lookup list, from inside the form itself.
 * Gated the same way every other Masters write is — module access, not
 * `requireAdmin()` — since this "+Add" is part of the onboarding flow, not
 * the separate /master-setup/libraries admin screen.
 */
export async function addKycLookupOption(listKey: LookupListKey, label: string): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = label.trim();
  if (!clean) return { ok: false, error: "Enter a value first." };
  if (clean.length > 200) return { ok: false, error: "That's too long." };

  const existing = await db
    .select({ id: lookupItems.id })
    .from(lookupItems)
    .where(and(eq(lookupItems.listKey, listKey), sql`lower(${lookupItems.label}) = lower(${clean})`))
    .limit(1);
  if (existing[0]) return { ok: true, id: existing[0].id };

  try {
    const [row] = await db
      .insert(lookupItems)
      .values({ listKey, label: clean, createdById: g.me.id })
      .returning({ id: lookupItems.id });
    revalidateKyc();
    return { ok: true, id: row?.id };
  } catch (err) {
    return { ok: false, error: dbError(err, "option") };
  }
}

async function addRosterOption(
  table: typeof designations | typeof departments,
  name: string,
): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = name.trim();
  if (!clean) return { ok: false, error: "Enter a name first." };
  if (clean.length > 120) return { ok: false, error: "That's too long." };

  const existing = await db
    .select({ id: table.id })
    .from(table)
    .where(sql`lower(${table.name}) = lower(${clean})`)
    .limit(1);
  if (existing[0]) return { ok: true, id: existing[0].id };

  try {
    const [row] = await db.insert(table).values({ name: clean }).returning({ id: table.id });
    revalidateKyc();
    return { ok: true, id: row?.id };
  } catch (err) {
    return { ok: false, error: dbError(err, "name") };
  }
}

export async function addKycDesignation(name: string): Promise<Result> {
  return addRosterOption(designations, name);
}

export async function addKycDepartment(name: string): Promise<Result> {
  return addRosterOption(departments, name);
}

/* ── Documents (post-save only — same rule the form's UI enforces) ──────── */

export type AttachResult = { ok: true; id?: string; url?: string } | { ok: false; error: string };

const MAX_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_TTL_SECONDS = 60 * 5;
const DISALLOWED_EXTENSIONS =
  /\.(exe|com|cmd|bat|msi|scr|pif|vbs|js|mjs|cjs|jar|sh|bash|app|dmg|ps1|psm1|reg|hta|cpl|gadget)$/i;
const DISALLOWED_MIME_TYPES = new Set<string>([
  "application/x-msdownload",
  "application/x-msdos-program",
  "application/x-executable",
  "application/x-mach-binary",
  "application/vnd.microsoft.portable-executable",
  "application/x-sh",
  "application/x-shellscript",
  "text/x-shellscript",
]);

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "file";
}

async function logDocEvent(input: {
  documentId: string | null;
  documentTitle: string;
  actorId: string;
  eventType: "created" | "deleted";
  toValue?: unknown;
}): Promise<void> {
  try {
    await db.insert(documentEvents).values({
      documentId: input.documentId,
      documentTitle: input.documentTitle,
      actorId: input.actorId,
      eventType: input.eventType,
      fromValue: null as never,
      toValue: (input.toValue ?? null) as never,
    });
  } catch (err) {
    console.warn("[client-kyc-attachments] audit write failed", err);
  }
}

export async function attachClientKycFile(form: FormData): Promise<AttachResult> {
  const customerMasterId = String(form.get("customerMasterId") ?? "");
  if (!isUuid(customerMasterId)) return { ok: false, error: "Save the client first." };
  const g = await guard();
  if ("error" in g) return g.error;

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Pick a file to attach." };
  }
  if (file.size > MAX_BYTES) return { ok: false, error: "File exceeds 25 MB." };
  if (DISALLOWED_EXTENSIONS.test(file.name) || (file.type && DISALLOWED_MIME_TYPES.has(file.type))) {
    return { ok: false, error: "This file type is not allowed." };
  }

  const title = String(form.get("title") ?? "").trim() || file.name;
  const path = `client-kyc/${customerMasterId}/${Date.now()}-${safeName(file.name)}`;

  const sb = getSupabaseAdmin();
  const { error: upErr } = await sb.storage
    .from(DOCUMENTS_BUCKET)
    .upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (upErr) return { ok: false, error: `Upload failed: ${upErr.message}` };

  try {
    const [row] = await db
      .insert(documents)
      .values({
        title: title.slice(0, 200),
        storagePath: path,
        linkUrl: null,
        mimeType: file.type || null,
        sizeBytes: file.size,
        customerMasterId,
        uploadedById: g.me.id,
      })
      .returning({ id: documents.id });
    await logDocEvent({
      documentId: row!.id,
      documentTitle: title,
      actorId: g.me.id,
      eventType: "created",
      toValue: { customerMasterId, mimeType: file.type || null, sizeBytes: file.size },
    });
    revalidateKyc();
    return { ok: true, id: row!.id };
  } catch (err) {
    await sb.storage.from(DOCUMENTS_BUCKET).remove([path]).catch(() => {});
    return { ok: false, error: `Could not save: ${(err as Error).message}` };
  }
}

/**
 * A short-lived download URL for one Client KYC attachment of `customerMasterId`.
 * The caller must pass the customer the attachment is expected to belong to;
 * the document must be attached to exactly that customer (and a stored file
 * must live under that customer's KYC folder) — being an admin alone doesn't
 * prove which record a document id belongs to. Every mismatch answers "not
 * found", before any link is returned or URL signed.
 */
export async function getClientKycAttachmentUrl(documentId: string, customerMasterId: string): Promise<AttachResult> {
  if (!isUuid(documentId) || !isUuid(customerMasterId)) return { ok: false, error: "Invalid id." };
  const g = await guard();
  if ("error" in g) return g.error;

  const doc = await db.query.documents.findFirst({
    where: and(eq(documents.id, documentId), eq(documents.customerMasterId, customerMasterId)),
    columns: { id: true, storagePath: true, linkUrl: true, customerMasterId: true },
  });
  if (!doc || doc.customerMasterId !== customerMasterId) return { ok: false, error: "Attachment not found." };
  if (doc.storagePath && !doc.storagePath.startsWith(`client-kyc/${customerMasterId}/`)) {
    return { ok: false, error: "Attachment not found." };
  }
  if (doc.linkUrl) return { ok: true, url: doc.linkUrl };
  if (!doc.storagePath) return { ok: false, error: "Attachment has no file." };

  const sb = getSupabaseAdmin();
  const { data, error } = await sb.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(doc.storagePath, DOWNLOAD_TTL_SECONDS);
  if (error || !data?.signedUrl) {
    return { ok: false, error: error?.message ?? "Could not create a download link." };
  }
  return { ok: true, url: data.signedUrl };
}

export async function removeClientKycAttachment(documentId: string): Promise<AttachResult> {
  if (!isUuid(documentId)) return { ok: false, error: "Invalid id." };
  const g = await guard();
  if ("error" in g) return g.error;

  const doc = await db.query.documents.findFirst({
    where: eq(documents.id, documentId),
    columns: { id: true, title: true, storagePath: true, customerMasterId: true, uploadedById: true },
  });
  if (!doc) return { ok: true };
  if (!g.me.isAdmin && doc.uploadedById !== g.me.id) {
    return { ok: false, error: "Only the person who attached this can remove it." };
  }

  if (doc.storagePath) {
    await getSupabaseAdmin()
      .storage.from(DOCUMENTS_BUCKET)
      .remove([doc.storagePath])
      .catch(() => {});
  }
  await db.delete(documents).where(eq(documents.id, documentId));
  await logDocEvent({
    documentId: null,
    documentTitle: doc.title,
    actorId: g.me.id,
    eventType: "deleted",
  });
  revalidateKyc();
  return { ok: true };
}

/* ── Bulk delete from the directory sections ─────────────────────────────── */

const MAX_BULK_DELETE = 200;

/**
 * Delete contact / address / bank child rows by id.
 *
 * One helper for the three because they differ only in the table: the guard,
 * the id validation, the cap and the revalidation are identical, and three
 * copies would drift.
 *
 * These are child rows of a client, not the client itself — deleting every
 * contact leaves the client standing with no contacts, which is exactly what
 * the Draft section is there to flag. Deleting a CLIENT stays where it was,
 * behind Client Master's own row menu.
 */
async function deleteKycChildren(
  table: typeof customerContacts | typeof customerAddresses | typeof customerBankAccounts,
  ids: string[],
  label: string,
): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = [...new Set(ids)].filter(isUuid);
  if (clean.length === 0) return { ok: false, error: "Nothing selected." };
  // A cap, not a page size: a request asking to delete thousands of rows is a
  // bug or a mistake, and either way is worth refusing rather than obeying.
  if (clean.length > MAX_BULK_DELETE) {
    return { ok: false, error: `Select ${MAX_BULK_DELETE} or fewer at a time.` };
  }

  try {
    await db.delete(table).where(inArray(table.id, clean));
  } catch (err) {
    return { ok: false, error: dbError(err, label) };
  }
  revalidateKyc();
  return { ok: true };
}

export async function deleteClientContacts(ids: string[]): Promise<Result> {
  return deleteKycChildren(customerContacts, ids, "contact");
}

export async function deleteClientAddresses(ids: string[]): Promise<Result> {
  return deleteKycChildren(customerAddresses, ids, "address");
}

export async function deleteClientBankAccounts(ids: string[]): Promise<Result> {
  return deleteKycChildren(customerBankAccounts, ids, "bank account");
}

/* ── Edit one record from the directory sections ─────────────────────────── */

/**
 * Update one contact / address / bank row.
 *
 * These write the same child tables the KYC form creates, and nothing more:
 * a directory edit fixes a typo in a phone number or moves a contact from
 * Purchase to Accounts. It cannot move a record to a different client —
 * `customer_master_id` is never in the payload, so a bad id cannot re-parent
 * someone's contact.
 */
export async function updateClientContact(
  id: string,
  values: unknown,
): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Invalid contact id." };

  const parsed = ClientKycContactSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const v = parsed.data;

  try {
    const rows = await db
      .update(customerContacts)
      .set({
        contactType: v.contactType,
        firstName: v.firstName,
        lastName: v.lastName,
        contactNo: v.contactNo,
        email: v.email,
        designationId: v.designationId,
        departmentId: v.departmentId,
        notes: v.notes,
      })
      .where(eq(customerContacts.id, id))
      .returning({ id: customerContacts.id });
    if (rows.length === 0) return { ok: false, error: "That contact is no longer there." };
  } catch (err) {
    return { ok: false, error: dbError(err, "contact") };
  }
  revalidateKyc();
  return { ok: true };
}

export async function updateClientAddress(id: string, values: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Invalid address id." };

  const parsed = ClientKycAddressSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const v = parsed.data;

  try {
    const rows = await db
      .update(customerAddresses)
      .set({
        addressType: v.addressType,
        line1: v.line1,
        line2: v.line2,
        line3: v.line3,
        line4: v.line4,
        city: v.city,
        state: v.state,
        country: v.country,
        pinCode: v.pinCode,
        email: v.email,
      })
      .where(eq(customerAddresses.id, id))
      .returning({ id: customerAddresses.id });
    if (rows.length === 0) return { ok: false, error: "That address is no longer there." };
  } catch (err) {
    return { ok: false, error: dbError(err, "address") };
  }
  revalidateKyc();
  return { ok: true };
}

export async function updateClientBankAccount(id: string, values: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Invalid account id." };

  const parsed = ClientKycBankAccountSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const v = parsed.data;

  try {
    const [row] = await db
      .update(customerBankAccounts)
      .set({
        accountName: v.accountName,
        bankName: v.bankName,
        accountNo: v.accountNo,
        ifscSwift: v.ifscSwift,
        branch: v.branch,
        accountType: v.accountType,
        isPrimary: v.isPrimary,
      })
      .where(eq(customerBankAccounts.id, id))
      .returning({ id: customerBankAccounts.id, customerMasterId: customerBankAccounts.customerMasterId });
    if (!row) return { ok: false, error: "That account is no longer there." };

    // At most one primary per client — the same rule saveClientKyc enforces on
    // create. Promoting this one has to demote whichever held it before, or
    // the client ends up with two accounts both claiming to be the primary.
    if (v.isPrimary) {
      await db
        .update(customerBankAccounts)
        .set({ isPrimary: false })
        .where(
          and(
            eq(customerBankAccounts.customerMasterId, row.customerMasterId),
            sql`${customerBankAccounts.id} <> ${id}`,
          ),
        );
    }
  } catch (err) {
    return { ok: false, error: dbError(err, "account") };
  }
  revalidateKyc();
  return { ok: true };
}

/* ── Dormant ─────────────────────────────────────────────────────────────── */

/**
 * Park clients as dormant, or bring them back.
 *
 * Dormant is not deleted and not a draft: the record keeps its code, its
 * contacts, its addresses and its bank accounts, and it stops appearing in
 * the Client Master, the Customer Master and the three directories. The
 * Client Master's Status filter set to Dormant is where it can be found and
 * reactivated — see lib/masters/dormancy.ts and the schema comment on
 * `customer_masters.dormant_at`.
 *
 * No completeness or stage check either way. A client is parked because you
 * stopped trading with it, which has nothing to do with whether its KYC is
 * finished, and a dormant client reactivated later is exactly the record it
 * was before.
 */
export async function setClientsDormant(ids: string[]): Promise<DormancyResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const res = await setCustomerDormancy(ids, true);
  if (res.ok) revalidateKyc();
  return res;
}

export async function reactivateClients(ids: string[]): Promise<DormancyResult> {
  const g = await guard();
  if ("error" in g) return g.error;
  const res = await setCustomerDormancy(ids, false);
  if (res.ok) revalidateKyc();
  return res;
}

/* ── Draft / Recycle Bin, in bulk ────────────────────────────────────────── */

/**
 * Move several drafts to the Recycle Bin at once.
 *
 * Nothing is destroyed — every field survives and Restore brings the record
 * back. That is why this is separate from `deleteMasterCustomer` and why the
 * Draft screen offers it instead of a delete.
 */
export async function recycleClientDrafts(ids: string[]): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = [...new Set(ids)].filter(isUuid);
  if (clean.length === 0) return { ok: false, error: "Nothing selected." };
  if (clean.length > MAX_BULK_DELETE) {
    return { ok: false, error: `Select ${MAX_BULK_DELETE} or fewer at a time.` };
  }

  try {
    const rows = await db
      .update(customerMasters)
      .set({ kycStage: "recycled", recycledAt: new Date(), updatedAt: new Date() })
      .where(and(inArray(customerMasters.id, clean), eq(customerMasters.kycStage, "draft")))
      .returning({ id: customerMasters.id });
    if (rows.length === 0) return { ok: false, error: "Those drafts are no longer there." };
  } catch (err) {
    return { ok: false, error: dbError(err, "draft") };
  }
  revalidateKyc();
  return { ok: true };
}

/**
 * Pull several records back out of the Recycle Bin.
 *
 * Each returns to the stage it actually belongs in — still-incomplete records
 * go back to Draft with a FRESH clock, complete ones become clients. A single
 * blanket UPDATE would either send finished records back to Draft or promote
 * unfinished ones to the Client Master, so the set is split first and written
 * as at most two statements rather than one per row.
 */
export async function restoreClientsFromRecycleBin(ids: string[]): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = [...new Set(ids)].filter(isUuid);
  if (clean.length === 0) return { ok: false, error: "Nothing selected." };
  if (clean.length > MAX_BULK_DELETE) {
    return { ok: false, error: `Select ${MAX_BULK_DELETE} or fewer at a time.` };
  }

  try {
    const rows = await db
      .select({
        id: customerMasters.id,
        name: customerMasters.name,
        gstin: customerMasters.gstin,
        panNo: customerMasters.panNo,
        salesRepId: customerMasters.salesRepId,
        contactCount: sql<number>`(
          select count(*)::int from customer_contacts c
          where c.customer_master_id = ${customerMasters.id}
            and coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), '') <> ''
            and (coalesce(c.contact_no, '') <> '' or coalesce(c.email, '') <> '')
        )`,
        billingCount: sql<number>`(
          select count(*)::int from customer_addresses a
          where a.customer_master_id = ${customerMasters.id}
            and a.address_type = 'billing'
            and coalesce(a.line1, '') <> '' and coalesce(a.city, '') <> ''
            and coalesce(a.pin_code, '') <> ''
        )`,
      })
      .from(customerMasters)
      .where(and(inArray(customerMasters.id, clean), eq(customerMasters.kycStage, "recycled")));

    if (rows.length === 0) return { ok: false, error: "Those records are no longer in the bin." };

    const toDraft: string[] = [];
    const toComplete: string[] = [];
    for (const r of rows) {
      const missing = missingKycFields({
        name: r.name,
        gstin: r.gstin,
        panNo: r.panNo,
        salesRepId: r.salesRepId,
        contacts: r.contactCount > 0 ? [{ firstName: "x", contactNo: "x" }] : [],
        addresses:
          r.billingCount > 0
            ? [{ addressType: "billing", line1: "x", city: "x", pinCode: "x" }]
            : [],
      });
      (missing.length > 0 ? toDraft : toComplete).push(r.id);
    }

    if (toDraft.length > 0) {
      await db
        .update(customerMasters)
        .set({
          kycStage: "draft",
          draftSince: new Date(),
          recycledAt: null,
          updatedAt: new Date(),
        })
        .where(inArray(customerMasters.id, toDraft));
    }
    if (toComplete.length > 0) {
      await db
        .update(customerMasters)
        .set({ kycStage: "complete", draftSince: null, recycledAt: null, updatedAt: new Date() })
        .where(inArray(customerMasters.id, toComplete));
    }
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
  revalidateKyc();
  return { ok: true };
}

/** Permanently delete records from the Recycle Bin. Cascades to their children. */
export async function deleteClientsPermanently(ids: string[]): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = [...new Set(ids)].filter(isUuid);
  if (clean.length === 0) return { ok: false, error: "Nothing selected." };
  if (clean.length > MAX_BULK_DELETE) {
    return { ok: false, error: `Select ${MAX_BULK_DELETE} or fewer at a time.` };
  }

  try {
    // Scoped to `recycled` on purpose: permanent deletion is reachable only
    // from the bin, so a live client can never be destroyed by a stale id.
    await db
      .delete(customerMasters)
      .where(and(inArray(customerMasters.id, clean), eq(customerMasters.kycStage, "recycled")));
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
  revalidateKyc();
  return { ok: true };
}

/**
 * Onboard drafts — move finished records out of Draft and into the Client
 * Master, which is the section that owns them from then on.
 *
 * Completeness is recomputed here rather than trusted from the list the user
 * was looking at. That list is a snapshot; the record may have been edited in
 * another tab since, and "Onboard" is precisely the action that must not let
 * a half-filled client through. Same `missingKycFields` rule the save path
 * and the Draft list use, so all three agree on what "finished" means.
 *
 * Partial success is reported, not hidden: onboarding four of six selected
 * rows and saying "6 onboarded" would be a lie the user only discovers when
 * two of them are still sitting in Draft.
 */
export async function onboardClientDrafts(
  ids: string[],
): Promise<Result & { onboarded?: number; blocked?: { name: string; missing: string[] }[] }> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = [...new Set(ids)].filter(isUuid);
  if (clean.length === 0) return { ok: false, error: "Nothing selected." };
  if (clean.length > MAX_BULK_DELETE) {
    return { ok: false, error: `Select ${MAX_BULK_DELETE} or fewer at a time.` };
  }

  try {
    const rows = await db
      .select({
        id: customerMasters.id,
        name: customerMasters.name,
        gstin: customerMasters.gstin,
        panNo: customerMasters.panNo,
        salesRepId: customerMasters.salesRepId,
        // The same two child questions listByStage asks, kept as counts so
        // this stays one round trip regardless of how many rows are selected.
        contactCount: sql<number>`(
          select count(*)::int from customer_contacts c
          where c.customer_master_id = ${customerMasters.id}
            and coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), '') <> ''
            and (coalesce(c.contact_no, '') <> '' or coalesce(c.email, '') <> '')
        )`,
        billingCount: sql<number>`(
          select count(*)::int from customer_addresses a
          where a.customer_master_id = ${customerMasters.id}
            and a.address_type = 'billing'
            and coalesce(a.line1, '') <> '' and coalesce(a.city, '') <> ''
            and coalesce(a.pin_code, '') <> ''
        )`,
      })
      .from(customerMasters)
      .where(and(inArray(customerMasters.id, clean), eq(customerMasters.kycStage, "draft")));

    if (rows.length === 0) return { ok: false, error: "Those records are no longer drafts." };

    const ready: string[] = [];
    const blocked: { name: string; missing: string[] }[] = [];
    for (const r of rows) {
      const missing = missingKycFields({
        name: r.name,
        gstin: r.gstin,
        panNo: r.panNo,
        salesRepId: r.salesRepId,
        contacts: r.contactCount > 0 ? [{ firstName: "x", contactNo: "x" }] : [],
        addresses:
          r.billingCount > 0
            ? [{ addressType: "billing", line1: "x", city: "x", pinCode: "x" }]
            : [],
      });
      if (missing.length === 0) ready.push(r.id);
      else blocked.push({ name: r.name, missing });
    }

    if (ready.length > 0) {
      await db
        .update(customerMasters)
        .set({
          kycStage: "complete",
          // The clock stops with the draft. Leaving `draftSince` set would
          // hand the nightly sweep a live client to reconsider.
          draftSince: null,
          recycledAt: null,
          updatedAt: new Date(),
        })
        .where(and(inArray(customerMasters.id, ready), eq(customerMasters.kycStage, "draft")));
    }

    revalidateKyc();
    return { ok: true, onboarded: ready.length, blocked };
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
}

/**
 * Save to Draft — the explicit action, and the only thing that creates a draft.
 *
 * Nothing writes a draft on the user's behalf. Half-typed text lives in the
 * browser (lib/masters/client-kyc-draft.ts) until someone presses this
 * button; a Draft list that fills itself with records nobody chose to save is
 * worse than useless, because it stops being a list of things to finish.
 *
 * Three rules:
 *
 *   1. Company Name is the only requirement — the same single `*` the form
 *      shows. A draft is by definition unfinished, so demanding anything more
 *      would defeat the point. `ClientKycSchema` already enforces exactly
 *      this, and an empty form comes back as a quiet no-op rather than an
 *      error to read.
 *   2. The row is reused. A draft opened by Restore sends its id back, so
 *      saving it again updates that record instead of leaving a trail of
 *      near-identical copies.
 *   3. The stage is always `draft`, never `complete`. Even a record that
 *      satisfies every requirement waits for a deliberate Onboarding — this
 *      button must never onboard a client on the user's behalf.
 */
export async function saveClientKycDraft(
  input: unknown,
): Promise<Result & { draftId?: string; skipped?: boolean }> {
  const g = await guard();
  if ("error" in g) return g.error;

  const parsed = ClientKycSchema.safeParse(input);
  // Nothing worth keeping yet (almost always: no Company Name). Reported as
  // success-with-skipped so a background autosave never surfaces a toast for
  // what is simply an empty form.
  if (!parsed.success) return { ok: true, skipped: true };
  const v = parsed.data;
  const creditLimit = v.creditLimit === null ? null : String(v.creditLimit);

  try {
    const draftId = await db.transaction(async (tx) => {
      const shared = kycColumnValues(v, creditLimit);
      let id: string;

      if (v.id) {
        const [row] = await tx
          .update(customerMasters)
          .set({
            ...shared,
            kycStage: "draft",
            // Saving restarts the 7-day clock: someone pressing this button is
            // the clearest evidence the record is still being worked on, which
            // is the distinction migration 0096 kept this column separate from
            // `updated_at` to express.
            draftSince: new Date(),
            recycledAt: null,
            // The form is handing the record back and clearing itself, so the
            // checkout ends here and the draft returns to the Draft list.
            editingSince: null,
            updatedAt: new Date(),
          })
          .where(and(eq(customerMasters.id, v.id), eq(customerMasters.kycStage, "draft")))
          .returning({ id: customerMasters.id });
        // The row was finished, recycled or deleted elsewhere while this form
        // sat open. Start a fresh draft rather than resurrecting it — the
        // user is still typing, and losing their work to a stale id would be
        // the exact failure this function exists to prevent.
        if (row) {
          id = row.id;
        } else {
          const [code] = await nextCustomerCodes(1);
          const [fresh] = await tx
            .insert(customerMasters)
            .values({ ...shared, code, kycStage: "draft", draftSince: new Date(), createdById: g.me.id })
            .returning({ id: customerMasters.id });
          id = fresh!.id;
        }
      } else {
        const [code] = await nextCustomerCodes(1);
        const [row] = await tx
          .insert(customerMasters)
          .values({ ...shared, code, kycStage: "draft", draftSince: new Date(), createdById: g.me.id })
          .returning({ id: customerMasters.id });
        id = row!.id;
      }

      await replaceKycChildren(tx, id, v);
      return id;
    });

    // Only the Draft list is revalidated. `revalidateKyc()` busts seven paths
    // including the form itself, which on a keystroke-driven autosave would
    // mean re-rendering the page the user is typing into.
    revalidatePath("/forms/client-kyc/drafts");
    return { ok: true, draftId };
  } catch (err) {
    return { ok: false, error: dbError(err, "customer code") };
  }
}

/**
 * Check one draft out of the Draft list and into the KYC form.
 *
 * What Restore calls before it opens the form. The row stays exactly where it
 * is — same stage, same code, same children — it is only marked as open on
 * someone's screen, which is what takes it out of the Draft list. Being in
 * the list and in the form at once made one record look like two, and invited
 * two people to finish it in parallel.
 *
 * Nothing here can lose the record: the mark is a timestamp, and
 * `releaseStaleCheckouts` puts back anything left open for more than
 * CHECKOUT_EXPIRY_MINUTES. Failing to check out is likewise not fatal — the
 * caller opens the form regardless, so the worst case is a draft that shows
 * in both places, never one that shows in neither.
 */
export async function checkOutClientDraft(id: string): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Not a valid draft." };

  try {
    const [row] = await db
      .update(customerMasters)
      .set({ editingSince: new Date(), updatedAt: new Date() })
      .where(and(eq(customerMasters.id, id), eq(customerMasters.kycStage, "draft")))
      .returning({ id: customerMasters.id });
    if (!row) return { ok: false, error: "That record is no longer a draft." };
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
  revalidatePath("/forms/client-kyc/drafts");
  return { ok: true };
}

/**
 * Put a checked-out draft back in the Draft list without going through a save.
 *
 * The escape hatch for "I opened this by mistake". A plain Save already
 * releases the checkout, so this exists only for leaving the form alone.
 */
export async function releaseClientDraft(id: string): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Not a valid draft." };

  try {
    await db
      .update(customerMasters)
      .set({ editingSince: null, updatedAt: new Date() })
      .where(and(eq(customerMasters.id, id), eq(customerMasters.kycStage, "draft")));
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
  revalidatePath("/forms/client-kyc/drafts");
  return { ok: true };
}

/**
 * Edit one onboarded client, in place, from the Client Master.
 *
 * The Client Master used to send Edit to /masters/customers, which is a
 * different screen over the same table showing a different subset of it — so
 * fixing a KYC field meant leaving the section you were in and finding a form
 * that did not have that field. Every other Client KYC directory edits its
 * own records where they sit; this makes the Client Master do the same.
 *
 * Scoped to kyc_stage = 'complete'. Drafts are edited by restoring them into
 * the KYC form, which is the screen that can complete them; letting this
 * dialog write to a draft would be a second, partial way to finish one.
 */
/**
 * Set which products a client buys, from the Client Master's Product Types
 * cell.
 *
 * Its own action because Product Types is the one field on that screen which
 * does not live on `customer_masters` — it is `customer_product_map`, a row
 * per product. `updateClientMasterRecord` writes the client row and nothing
 * else, and widening it to reach into a child table would make every
 * single-field edit on that screen a two-table write.
 *
 * Takes product NAMES, because that is what the cell shows and what the
 * option list offers; anything that doesn't resolve to an active product is
 * dropped rather than guessed at. Replace-all, the same shape the KYC form's
 * own save uses, so the two cannot disagree about what the set means.
 */
export async function updateClientProducts(id: string, names: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Invalid id." };

  const parsed = z.array(z.string().trim().min(1).max(200)).max(200).safeParse(names);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };

  try {
    const wanted = new Set(parsed.data.map((n) => n.toLowerCase()));
    const active = await db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(and(eq(products.isActive, true), isNull(products.tallyGuid)));
    const ids = active.filter((p) => wanted.has(p.name.toLowerCase())).map((p) => p.id);

    await db.transaction(async (tx) => {
      // The client has to exist and be onboarded — the same gate
      // `updateClientMasterRecord` applies, so a draft can't be edited here.
      const [row] = await tx
        .select({ id: customerMasters.id })
        .from(customerMasters)
        .where(and(eq(customerMasters.id, id), eq(customerMasters.kycStage, "complete")));
      if (!row) throw new Error("stage");

      await tx.delete(customerProductMap).where(eq(customerProductMap.customerId, id));
      if (ids.length > 0) {
        await tx
          .insert(customerProductMap)
          .values(ids.map((productId) => ({ customerId: id, productId })));
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message === "stage") {
      return { ok: false, error: "That client is no longer in the Client Master." };
    }
    return { ok: false, error: dbError(err, "client") };
  }
  revalidateKyc();
  return { ok: true, id };
}

export async function updateClientMasterRecord(id: string, input: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(id)) return { ok: false, error: "Invalid id." };

  const parsed = ClientMasterEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const v = parsed.data;

  try {
    // The limit BEFORE this write, so a change to it can be recorded. One
    // small read rather than a trigger: the audit row is worth little without
    // an author, and a trigger has no idea who is signed in.
    const [before] = await db
      .select({ creditLimit: customerMasters.creditLimit, isActive: customerMasters.isActive })
      .from(customerMasters)
      .where(eq(customerMasters.id, id));
    // Active is an admin's decision, and logged (see saveClientChanges).
    const activeChanged = before !== undefined && before.isActive !== v.isActive;
    if (activeChanged && !g.me.isAdmin) return { ok: false, error: ONLY_ADMINS_ACTIVE };

    const [row] = await db
      .update(customerMasters)
      .set({
        name: v.name,
        gstin: v.gstin,
        referenceBy: v.reference,
        salesRepId: v.salesRepId,
        // The form's "Grade" is this column under another name — see the
        // schema comment on ClientKycSchema.grade.
        volumeClass: v.grade,
        customerTypes: v.customerTypes,
        industryTypes: v.industryTypes,
        tags: v.tags,
        panNo: v.panNo,
        msmeUdyamNo: v.msmeUdyamNo,
        gstRegistrationType: v.gstRegistrationType,
        state: v.state,
        tinNumber: v.tinNumber,
        testCertificateNeeded: v.testCertificateNeeded,
        website: v.website,
        tcsApplicable: v.tcsApplicable,
        // Only when it was actually sent — see the schema's note. The Client
        // Master's screens don't carry city, and writing it unconditionally
        // nulled the billing city on every edit made from them.
        ...(v.city !== undefined && { city: v.city }),
        paymentTerms: v.paymentTerms,
        freightCharges: v.freightCharges,
        creditPeriodDays: v.creditDays,
        creditLimit: v.creditLimit === null ? null : String(v.creditLimit),
        transporter: v.transporter,
        quantityDeviation: v.quantityDeviation,
        otherReferences: v.otherReferences,
        notes: v.notes,
        exportClient: v.exportClient,
        iecNumber: v.iecNumber,
        currency: v.currency,
        country: v.country,
        isActive: v.isActive,
        focusedView: v.focusedView,
        updatedAt: new Date(),
      })
      .where(and(eq(customerMasters.id, id), eq(customerMasters.kycStage, "complete")))
      .returning({ id: customerMasters.id, code: customerMasters.code });
    if (!row) return { ok: false, error: "That client is no longer in the Client Master." };

    if (activeChanged) {
      await db
        .insert(settingsEvents)
        .values(activeChangeAuditRow(g.me.id, { id, name: v.name, code: row.code, gstin: v.gstin }, !v.isActive, v.isActive, "Edited in the Client Master"));
    }
    await recordCreditLimitChange(id, before?.creditLimit ?? null, v.creditLimit, g.me.id);
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
  revalidateKyc();
  return { ok: true, id };
}

/**
 * Verify one GSTIN against the GST registry, for the KYC form's Verify button.
 *
 * The credentials live in the server environment and the lookup runs here, so
 * nothing about Sandbox — key, secret or token — is reachable from the
 * browser. Only the handful of fields the form actually fills come back; the
 * raw upstream response is not forwarded.
 *
 * Shape is checked before the network is touched, so a half-typed number costs
 * nothing and cannot burn quota.
 */
export async function verifyGstin(
  gstin: string,
): Promise<{ ok: true; data: GstinDetails } | { ok: false; error: string }> {
  const g = await guard();
  if ("error" in g) return g.error;

  const clean = typeof gstin === "string" ? gstin.trim().toUpperCase() : "";
  if (!isPlausibleGstin(clean)) return { ok: false, error: "Enter a valid GSTIN." };

  const res = await lookupGstin(clean);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: res.data };
}

/* ── Bulk import from the Client Master sheet ────────────────────────────── */

export type BulkImportClientsResult =
  | { ok: false; error: string }
  | {
      ok: true;
      /** One per row sent: imported, updated, skipped or failed, with why. */
      outcomes: RowOutcome[];
    };

const BulkImportInput = z.object({
  /** What to do with a company that is already in the Customer Master. */
  mode: z.enum(["skip", "fill"]),
  rows: z
    .array(
      z.object({
        /** The row's number in the file or sheet, so the report can name it. */
        rowNo: z.number().int().min(1).max(1_000_000),
        values: z.record(z.string(), z.string().max(4000)),
      }),
    )
    .min(1, "Nothing to import.")
    .max(IMPORT_SERVER_MAX_ROWS, `Send at most ${IMPORT_SERVER_MAX_ROWS} rows at a time.`),
});

/**
 * Import one batch of rows from Bulk Import (the sheet sends a 5,000-row file
 * as batches of about 200, one call each).
 *
 * Rows land in the Client Master, not in Drafts: a list of companies with
 * nothing but names and GST numbers is a perfectly ordinary thing to import,
 * and judging it by `missingKycFields` would send the lot to Drafts. A client
 * onboarded one at a time still goes through the form and is judged by it.
 *
 * Only Company is required. An invalid value is left blank and reported; a
 * repeated GSTIN imports and is flagged; a company that already exists is
 * skipped, or has its blank fields filled — never overwritten, and never
 * created twice. lib/forms/client-import-run.ts has the details.
 */
export async function bulkImportClients(input: unknown): Promise<BulkImportClientsResult> {
  const g = await guard();
  if ("error" in g) return g.error;

  const parsed = BulkImportInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };

  try {
    const ctx = await listClientBulkOptions();
    const has = await customer0145();
    const outcomes = await runClientImportBatch({
      meId: g.me.id,
      mode: parsed.data.mode,
      rows: parsed.data.rows,
      ctx,
      stampEditor: has.updatedBy,
    });
    if (outcomes.some((o) => o.status === "imported" || o.status === "updated")) revalidateKyc();
    return { ok: true, outcomes };
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
}

const PreviewInput = z.object({
  names: z.array(z.string().max(400)).max(IMPORT_MAX_ROWS),
  gstins: z.array(z.string().max(40)).max(IMPORT_MAX_ROWS),
});

export type PreviewClientImportResult =
  | { ok: false; error: string }
  | { ok: true; matches: ExistingMatch[]; owners: GstinOwner[] };

/**
 * The preview's one question to the server: which of these company names and
 * GSTINs are already saved, and as what. Reads only — nothing is saved until
 * Import is clicked.
 *
 * Every record is read (complete, draft and recycled) and matched here with
 * `companyKey` — the same match the import itself makes — and only the
 * matches go back.
 */
export async function previewClientImport(input: unknown): Promise<PreviewClientImportResult> {
  const g = await guard();
  if ("error" in g) return g.error;

  const parsed = PreviewInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };

  const names = new Set(parsed.data.names.map(companyKey).filter(Boolean));
  const gstins = new Set(
    parsed.data.gstins.map(gstinKey).filter((k): k is string => Boolean(k)),
  );

  try {
    const rows = await db
      .select({
        id: customerMasters.id,
        name: customerMasters.name,
        stage: customerMasters.kycStage,
        gstin: customerMasters.gstin,
      })
      .from(customerMasters);

    const matches: ExistingMatch[] = [];
    const owners: GstinOwner[] = [];
    for (const r of rows) {
      const key = companyKey(r.name);
      if (names.has(key)) matches.push({ key, id: r.id, name: r.name, stage: r.stage });
      const gk = gstinKey(r.gstin);
      if (gk && gstins.has(gk)) owners.push({ gstin: gk, id: r.id, name: r.name });
    }
    return { ok: true, matches, owners };
  } catch (err) {
    return { ok: false, error: dbError(err, "client") };
  }
}

/* ── Duplicate flags: "Not a duplicate", and its undo ───────────────────────── */

const NOT_DUPLICATE_NEEDS_0145 =
  "“Not a duplicate” is not switched on yet: migration 0145 has not been run on this database.";

const MarkNotDuplicateInput = z.object({
  kind: z.enum(["gstin", "name"]),
  memberIds: z
    .array(z.string().uuid())
    .min(2, "Pick at least two customers.")
    .max(500, "A group of more than 500 customers cannot be marked at once."),
});

export type DuplicateReviewResult = { ok: true; review: DuplicateReview } | { ok: false; error: string };

/**
 * "Not a duplicate": these customers share a GSTIN, or a name, and are
 * nevertheless different customers. Saves who said so and when; changes no
 * customer. The badge clears for exactly these customers — another customer
 * joining the group brings it back.
 *
 * The group is checked again here, from the saved records: the screen may be
 * out of date, and a review that names customers who no longer match would
 * hide a flag nobody looked at.
 */
export async function markNotDuplicate(input: unknown): Promise<DuplicateReviewResult> {
  const g = await guard();
  if ("error" in g) return g.error;

  const parsed = MarkNotDuplicateInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const { kind } = parsed.data;
  const memberIds = [...new Set(parsed.data.memberIds)];
  if (memberIds.length < 2) return { ok: false, error: "Pick at least two customers." };

  try {
    if (!(await customer0145()).reviews) return { ok: false, error: NOT_DUPLICATE_NEEDS_0145 };

    const rows = await db
      .select({ id: customerMasters.id, name: customerMasters.name, gstin: customerMasters.gstin, stage: customerMasters.kycStage })
      .from(customerMasters)
      .where(inArray(customerMasters.id, memberIds));
    if (rows.length !== memberIds.length || rows.some((r) => r.stage !== "complete")) {
      return { ok: false, error: "Some of these customers are no longer in the Customer Master. Refresh the page." };
    }
    const keys = new Set(rows.map((r) => duplicateKey(kind, r)));
    const [key] = [...keys];
    if (keys.size !== 1 || !key) {
      return {
        ok: false,
        error: `These customers no longer share ${kind === "gstin" ? "a GSTIN" : "a name"}. Refresh the page.`,
      };
    }
    if (key.length > MAX_GROUP_KEY) return { ok: false, error: "That name is too long to mark." };

    const [saved] = await db
      .insert(customerDuplicateReviews)
      .values({ kind, groupKey: key, memberIds, markedById: g.me.id })
      .returning({ id: customerDuplicateReviews.id, markedAt: customerDuplicateReviews.markedAt });
    revalidateKyc();
    return {
      ok: true,
      review: {
        id: saved!.id,
        kind,
        groupKey: key,
        memberIds,
        markedByName: g.me.name,
        markedAt: saved!.markedAt.toISOString(),
      },
    };
  } catch (err) {
    return { ok: false, error: dbError(err, "review") };
  }
}

/**
 * Undo a "Not a duplicate": the group is flagged again. The review is kept,
 * with who undid it and when — nothing is deleted.
 */
export async function undoNotDuplicate(reviewId: unknown): Promise<Result> {
  const g = await guard();
  if ("error" in g) return g.error;
  if (!isUuid(reviewId)) return { ok: false, error: "That review was not found." };

  try {
    if (!(await customer0145()).reviews) return { ok: false, error: NOT_DUPLICATE_NEEDS_0145 };
    const done = await db
      .update(customerDuplicateReviews)
      .set({ undoneAt: new Date(), undoneById: g.me.id })
      .where(and(eq(customerDuplicateReviews.id, reviewId), isNull(customerDuplicateReviews.undoneAt)))
      .returning({ id: customerDuplicateReviews.id });
    if (done.length === 0) return { ok: false, error: "That was already undone. Refresh the page." };
    revalidateKyc();
    return { ok: true, id: reviewId };
  } catch (err) {
    return { ok: false, error: dbError(err, "review") };
  }
}

/* ── Save only what changed ──────────────────────────────────────────────── */

const EditScalar = z.union([z.string().max(4000), z.boolean(), z.number(), z.null()]);
const SaveClientChangesInput = z.object({
  id: z.string().uuid("Invalid id."),
  /** The fields that changed, as the screen holds them. */
  changes: z.record(z.string(), EditScalar),
  /** The value each of those fields had when the screen loaded it. */
  base: z.record(z.string(), EditScalar).default({}),
});

export type SaveClientChangesResult =
  | { ok: true; row: ClientMasterRow | null; saved: string[]; warnings: string[] }
  | { ok: false; error: string; field?: string; conflict?: boolean; row?: ClientMasterRow | null };

/** Thrown inside the transaction so nothing of a refused save is kept. */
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
    readonly fields: { label: string; now: EditValue }[],
    readonly by: string | null,
    readonly at: Date,
  ) {
    super("conflict");
  }
}

/** Where each customer field lives on customer_masters, where the names differ. */
const CUSTOMER_COLUMN: Record<string, keyof typeof customerMasters.$inferInsert> = {
  reference: "referenceBy",
  grade: "volumeClass",
  creditDays: "creditPeriodDays",
};
const CONTACT_COLUMN = {
  contactFirstName: "firstName",
  contactLastName: "lastName",
  contactNo: "contactNo",
  contactEmail: "email",
} as const;
const ADDRESS_COLUMN = { addressStreet: "line1", addressCity: "city", addressPinCode: "pinCode" } as const;

async function freshClientRow(id: string): Promise<ClientMasterRow | null> {
  return (await listClientMasterRows({ ids: [id] }))[0] ?? null;
}

/**
 * Save the fields of one customer that changed — and only those.
 *
 * Every Customer Master screen saves through this: a Table cell, the Edit
 * dialog, a Grid row. Each sends the fields it changed and the value each had
 * when it loaded them (`base`). The customer, its primary contact and its
 * primary address are locked and read again here, and a field someone else
 * changed meanwhile is refused with who and when, rather than overwritten —
 * nothing of that save is kept, and the fresh row comes back so the screen
 * can show it. Everything else on the record is left exactly as it is.
 *
 * Any field but Company can be saved blank; a format is checked only when a
 * value is entered (lib/masters/customer-edit.ts). A GSTIN another customer
 * has is saved, with a warning naming them. Contact and address fields write
 * the primary contact (marked primary, else the oldest) and the primary
 * address (the oldest), creating one when the customer has none. Records who
 * saved it once migration 0145 is in.
 */
export async function saveClientChanges(input: unknown): Promise<SaveClientChangesResult> {
  const g = await guard();
  if ("error" in g) return g.error;

  const parsed = SaveClientChangesInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodError(parsed.error) };
  const { id, changes, base } = parsed.data;

  const fields: CustomerEditField[] = [];
  for (const key of Object.keys(changes)) {
    const field = EDIT_FIELD.get(key);
    if (!field) return { ok: false, error: `${key} cannot be edited here.` };
    fields.push(field);
  }
  const wanted = new Map(fields.map((f) => [f.key, canonical(f, changes[f.key])]));
  // Every check that needs nothing saved: all but the pin code, whose rule
  // depends on the address's country.
  for (const f of fields) {
    if (f.format === "pin") continue;
    const err = checkValue(f, wanted.get(f.key)!);
    if (err) return { ok: false, error: err, field: f.key };
  }

  let saved: string[] = [];
  let limit: { before: string | null; after: number | null } | null = null;
  try {
    const has = await customer0145();
    await db.transaction(async (tx) => {
      const [c] = await tx
        .select()
        .from(customerMasters)
        .where(and(eq(customerMasters.id, id), eq(customerMasters.kycStage, "complete")))
        .for("update");
      if (!c) throw new GoneError();
      const [contact] = await tx
        .select()
        .from(customerContacts)
        .where(eq(customerContacts.customerMasterId, id))
        .orderBy(desc(customerContacts.isPrimary), asc(customerContacts.createdAt), asc(customerContacts.sortOrder))
        .limit(1)
        .for("update");
      const [address] = await tx
        .select()
        .from(customerAddresses)
        .where(eq(customerAddresses.customerMasterId, id))
        .orderBy(asc(customerAddresses.createdAt), asc(customerAddresses.sortOrder))
        .limit(1)
        .for("update");

      const rawNow = (f: CustomerEditField): unknown => {
        if (f.target === "contact") return contact?.[CONTACT_COLUMN[f.key as keyof typeof CONTACT_COLUMN]] ?? null;
        if (f.target === "address") return address?.[ADDRESS_COLUMN[f.key as keyof typeof ADDRESS_COLUMN]] ?? null;
        return (c as Record<string, unknown>)[CUSTOMER_COLUMN[f.key] ?? f.key] ?? null;
      };
      const now = (f: CustomerEditField) => canonical(f, rawNow(f) as never);

      for (const f of fields) {
        if (f.format !== "pin") continue;
        const err = checkValue(f, wanted.get(f.key)!, { addressCountry: address?.country ?? null });
        if (err) throw new FieldError(f.key, err);
      }

      // Someone else changed a field this save changes, since it was loaded.
      const conflicts = fields
        .filter((f) => f.key in base)
        .map((f) => ({ f, current: now(f) }))
        .filter(({ f, current }) => !sameValue(current, canonical(f, base[f.key])) && !sameValue(current, wanted.get(f.key)!));
      if (conflicts.length > 0) {
        let by: string | null = null;
        if (has.updatedBy) {
          const [e] = await tx
            .select({ name: employees.name })
            .from(customerMasterEditor)
            .innerJoin(employees, eq(employees.id, customerMasterEditor.updatedById))
            .where(eq(customerMasterEditor.id, id));
          by = e?.name ?? null;
        }
        throw new EditConflict(
          conflicts.map(({ f, current }) => ({ label: f.label, now: current })),
          by,
          c.updatedAt,
        );
      }

      const changed = fields.filter((f) => !sameValue(now(f), wanted.get(f.key)!));
      if (changed.length === 0) return;
      // Active is an admin's decision, and logged. Anyone else's edits save as
      // before; a change to Active from them refuses this save.
      const activeTo = changed.some((f) => f.key === "isActive") ? wanted.get("isActive") === true : null;
      if (activeTo !== null && !g.me.isAdmin) throw new FieldError("isActive", ONLY_ADMINS_ACTIVE);
      saved = changed.map((f) => f.label);
      const value = (f: CustomerEditField) => wanted.get(f.key)!;

      const patch: Record<string, unknown> = {};
      for (const f of changed.filter((x) => x.target === "customer")) {
        const v = value(f);
        patch[CUSTOMER_COLUMN[f.key] ?? f.key] = f.kind === "money" && v !== null ? String(v) : v;
      }

      const contactSet: Record<string, unknown> = {};
      for (const f of changed.filter((x) => x.target === "contact")) {
        contactSet[CONTACT_COLUMN[f.key as keyof typeof CONTACT_COLUMN]] = value(f);
      }
      if (Object.keys(contactSet).length > 0) {
        if (contact) {
          await tx.update(customerContacts).set(contactSet).where(eq(customerContacts.id, contact.id));
        } else if (Object.values(contactSet).some((v) => v !== null)) {
          await tx.insert(customerContacts).values({ customerMasterId: id, contactType: "other", isPrimary: true, sortOrder: 0, ...contactSet });
        }
      }

      const addressSet: Record<string, unknown> = {};
      for (const f of changed.filter((x) => x.target === "address")) {
        addressSet[ADDRESS_COLUMN[f.key as keyof typeof ADDRESS_COLUMN]] = value(f);
      }
      if (Object.keys(addressSet).length > 0) {
        if (address) {
          await tx.update(customerAddresses).set(addressSet).where(eq(customerAddresses.id, address.id));
        } else if (Object.values(addressSet).some((v) => v !== null)) {
          await tx.insert(customerAddresses).values({ customerMasterId: id, addressType: "billing", sortOrder: 0, ...addressSet });
        }
        // customer_masters.city is the billing address's city, copied.
        if ("city" in addressSet && (!address || address.addressType === "billing")) patch.city = addressSet.city;
      }

      patch.updatedAt = new Date();
      await tx.update(customerMasters).set(patch).where(eq(customerMasters.id, id));
      if (has.updatedBy) {
        await tx.update(customerMasterEditor).set({ updatedById: g.me.id }).where(eq(customerMasterEditor.id, id));
      }
      if (activeTo !== null) {
        const after = { id, name: ("name" in patch ? patch.name : c.name) as string, code: c.code, gstin: ("gstin" in patch ? patch.gstin : c.gstin) as string | null };
        await tx.insert(settingsEvents).values(activeChangeAuditRow(g.me.id, after, c.isActive, activeTo, "Edited in the Customer Master"));
      }
      if (changed.some((f) => f.key === "creditLimit")) {
        limit = { before: c.creditLimit, after: value(EDIT_FIELD.get("creditLimit")!) as number | null };
      }
    });
  } catch (err) {
    if (err instanceof GoneError) return { ok: false, error: "That client is no longer in the Client Master." };
    if (err instanceof FieldError) return { ok: false, error: err.message, field: err.field };
    if (err instanceof EditConflict) {
      const what = err.fields.map((x) => `${x.label} (now ${showValue(x.now)})`).join(", ");
      return {
        ok: false,
        conflict: true,
        row: await freshClientRow(id).catch(() => null),
        error: `${err.by ?? "Someone else"} changed ${what} at ${fmtDateTime(err.at)}, while you were editing. Your change was not saved and the row now shows theirs; edit it again to replace it.`,
      };
    }
    return { ok: false, error: dbError(err, "client") };
  }

  const audit = limit as { before: string | null; after: number | null } | null;
  if (audit) await recordCreditLimitChange(id, audit.before, audit.after, g.me.id);
  if (saved.length > 0) revalidateKyc();

  // A GSTIN another customer has is allowed — and said.
  const warnings: string[] = [];
  const gstin = wanted.get("gstin");
  if (saved.includes("GSTIN") && typeof gstin === "string") {
    const others = await db
      .select({ name: customerMasters.name, code: customerMasters.code })
      .from(customerMasters)
      .where(
        and(
          ne(customerMasters.id, id),
          eq(customerMasters.kycStage, "complete"),
          sql`upper(regexp_replace(${customerMasters.gstin}, '\\s+', '', 'g')) = ${gstin}`,
        ),
      );
    for (const o of others) warnings.push(`GSTIN ${gstin} is also on ${o.name}${o.code ? ` (${o.code})` : ""}.`);
  }

  return { ok: true, row: await freshClientRow(id), saved, warnings };
}
