/**
 * The Vendor Master's reads, once migration 0146 is in (lib/vendors/vendor-0146.ts): every vendor with its primary
 * contact, address and bank account, where it came from, who last changed it, whether a document or balance uses it,
 * and whether a customer has its GSTIN.
 *
 * No access checks here: the pages and actions that call these check first (Admin & Master Setup: admin and the Forms
 * module; the Forms address: the Forms module, view-only, with bank account numbers hidden).
 *
 * Raw SQL with camel-case names and ISO times, so the rows read the same from postgres-js and from PGlite (the tests).
 */
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { maskAccountNo } from "@/lib/vendors/vendor-fields";
import { rowsOf } from "@/lib/vendors/vendor-store";
import type { DuplicateReview } from "@/lib/masters/customer-duplicates";

const iso = (col: string) => sql.raw(`to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);

export interface VendorMasterRow {
  id: string;
  name: string;
  code: string | null;
  tallyGuid: string | null;
  gstin: string | null;
  otherGstin: string | null;
  gstRegistrationType: string | null;
  panNo: string | null;
  tinNo: string | null;
  msmeNo: string | null;
  state: string | null;
  creditDays: number | null;
  paymentTerms: string | null;
  tallyGroup: string | null;
  mailingName: string | null;
  alias: string | null;
  notes: string | null;
  website: string | null;
  isActive: boolean;
  /* The primary contact */
  contactName: string | null;
  mobile: string | null;
  phone: string | null;
  fax: string | null;
  email: string | null;
  emailCc: string | null;
  /* The primary address */
  line1: string | null;
  line2: string | null;
  line3: string | null;
  line4: string | null;
  line5: string | null;
  city: string | null;
  pinCode: string | null;
  country: string | null;
  /* The primary bank account */
  accountName: string | null;
  bankName: string | null;
  /** Shown with all but its last four characters hidden on the view-only Forms screen. */
  accountNo: string | null;
  accountNoHidden: boolean;
  ifsc: string | null;
  contactCount: number;
  addressCount: number;
  bankCount: number;
  tallyFieldCount: number;
  /** Which import added it: Bulk Import ("vendor"), Tally Data Import ("tally") or neither (New vendor). */
  batchKind: "vendor" | "tally" | null;
  batchId: string | null;
  batchFile: string | null;
  batchAt: string | null;
  createdAt: string;
  updatedAt: string;
  updatedByName: string | null;
  /** How many documents and outstanding lines name it. A vendor in use can be deactivated, never deleted. */
  usedBy: number;
  /** A customer in the Customer Master has the same GSTIN. */
  alsoCustomer: boolean;
}

function rowsQuery(where: SQL | null, withTally: boolean): SQL {
  return sql`
    with cg as (
      select distinct upper(regexp_replace(gstin, '\\s+', '', 'g')) as g
      from customer_masters
      where kyc_stage = 'complete' and gstin is not null and btrim(gstin) <> ''
    )
    select
      v.id::text as "id", v.name as "name", v.code as "code", v.tally_guid as "tallyGuid", v.gstin as "gstin",
      v.other_gstin as "otherGstin", v.gst_registration_type as "gstRegistrationType", v.pan_no as "panNo",
      v.tin_no as "tinNo", v.msme_no as "msmeNo", v.state as "state", v.credit_period_days as "creditDays",
      v.payment_terms as "paymentTerms", v.tally_group as "tallyGroup", v.mailing_name as "mailingName",
      v.alias as "alias", v.notes as "notes", v.website as "website", v.is_active as "isActive",
      c.name as "contactName", c.mobile as "mobile", c.phone as "phone", c.fax as "fax", c.email as "email",
      c.email_cc as "emailCc",
      a.line1 as "line1", a.line2 as "line2", a.line3 as "line3", a.line4 as "line4", a.line5 as "line5",
      a.city as "city", a.pin_code as "pinCode", a.country as "country",
      b.account_name as "accountName", b.bank_name as "bankName", b.account_no as "accountNo", b.ifsc as "ifsc",
      (select count(*)::int from vendor_contacts x where x.vendor_master_id = v.id) as "contactCount",
      (select count(*)::int from vendor_addresses x where x.vendor_master_id = v.id) as "addressCount",
      (select count(*)::int from vendor_bank_accounts x where x.vendor_master_id = v.id) as "bankCount",
      (select count(*)::int from jsonb_object_keys(v.tally_data)) as "tallyFieldCount",
      case when v.vendor_import_batch_id is not null then 'vendor' when v.import_batch_id is not null then 'tally' end as "batchKind",
      coalesce(v.vendor_import_batch_id, v.import_batch_id)::text as "batchId",
      coalesce(vb.file_name, tb.file_name) as "batchFile",
      ${iso("coalesce(vb.created_at, tb.created_at)")} as "batchAt",
      ${iso("v.created_at")} as "createdAt",
      ${iso("v.updated_at")} as "updatedAt",
      e.name as "updatedByName",
      ((select count(*) from tally_documents d where d.vendor_master_id = v.id)
        + (select count(*) from tally_outstanding_lines o where o.vendor_master_id = v.id))::int as "usedBy",
      (cg.g is not null) as "alsoCustomer"
      ${withTally ? sql`, v.tally_data::text as "tallyDataText"` : sql``}
    from vendor_masters v
    left join lateral (
      select * from vendor_contacts x where x.vendor_master_id = v.id order by x.is_primary desc, x.sort_order, x.created_at limit 1
    ) c on true
    left join lateral (
      select * from vendor_addresses x where x.vendor_master_id = v.id order by x.is_primary desc, x.sort_order, x.created_at limit 1
    ) a on true
    left join lateral (
      select * from vendor_bank_accounts x where x.vendor_master_id = v.id order by x.is_primary desc, x.sort_order, x.created_at limit 1
    ) b on true
    left join vendor_import_batches vb on vb.id = v.vendor_import_batch_id
    left join tally_import_batches tb on tb.id = v.import_batch_id
    left join employees e on e.id = v.updated_by_id
    left join cg on v.gstin is not null and cg.g = upper(regexp_replace(v.gstin, '\\s+', '', 'g'))
    ${where ? sql`where ${where}` : sql``}
    order by v.name`;
}

const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

type RawRow = Omit<VendorMasterRow, "accountNoHidden"> & { tallyDataText?: string };

function finish(r: RawRow, maskBank: boolean): VendorMasterRow {
  const { tallyDataText: _t, ...row } = r;
  const hidden = maskBank && Boolean(row.accountNo);
  return { ...row, accountNo: maskBank ? maskAccountNo(row.accountNo) : row.accountNo, accountNoHidden: hidden };
}

/** Every vendor, or only these. `maskBank`: hide all but the last four characters of each account number. */
export async function listVendorMasterRows(opts: { ids?: readonly string[]; maskBank?: boolean } = {}): Promise<VendorMasterRow[]> {
  if (opts.ids && opts.ids.length === 0) return [];
  const where = opts.ids ? sql`v.id in (${idList(opts.ids)})` : null;
  const rows = rowsOf<RawRow>(await db.execute(rowsQuery(where, false)));
  return rows.map((r) => finish(r, opts.maskBank === true));
}

/** The vendors "Download data in template format" writes, with their other Tally fields. */
export async function listVendorTemplateRows(ids: readonly string[]): Promise<(VendorMasterRow & { tallyData: Record<string, string> })[]> {
  if (ids.length === 0) return [];
  const rows = rowsOf<RawRow>(await db.execute(rowsQuery(sql`v.id in (${idList(ids)})`, true)));
  return rows.map((r) => ({ ...finish(r, false), tallyData: parseObject(r.tallyDataText) }));
}

function parseObject(text: string | null | undefined): Record<string, string> {
  if (!text) return {};
  try {
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, x === null || x === undefined ? "" : String(x)]));
  } catch {
    return {};
  }
}

export interface VendorContactRow {
  id: string;
  name: string | null;
  mobile: string | null;
  phone: string | null;
  fax: string | null;
  email: string | null;
  emailCc: string | null;
  designation: string | null;
  isPrimary: boolean;
}
export interface VendorAddressRow {
  id: string;
  label: string | null;
  line1: string | null;
  line2: string | null;
  line3: string | null;
  line4: string | null;
  line5: string | null;
  city: string | null;
  pinCode: string | null;
  country: string | null;
  isPrimary: boolean;
}
export interface VendorBankRow {
  id: string;
  accountName: string | null;
  bankName: string | null;
  accountNo: string | null;
  ifsc: string | null;
  branch: string | null;
  isPrimary: boolean;
}
export interface VendorBankEventRow {
  id: string;
  action: "added" | "changed" | "removed";
  source: "edit" | "import" | "tally";
  oldValue: Record<string, string | boolean | null> | null;
  newValue: Record<string, string | boolean | null> | null;
  changedByName: string | null;
  changedAt: string;
}
export interface VendorDetail {
  row: VendorMasterRow;
  tallyData: Record<string, string>;
  asImported: Record<string, string>;
  contacts: VendorContactRow[];
  addresses: VendorAddressRow[];
  banks: VendorBankRow[];
  /** Empty for the view-only screen. */
  bankHistory: VendorBankEventRow[];
  documents: { type: string; n: number }[];
  outstandingLines: number;
}

const ORDER = sql.raw("order by is_primary desc, sort_order, created_at");

/** One vendor in full. Null: no such vendor. */
export async function getVendorDetail(id: string, opts: { maskBank?: boolean } = {}): Promise<VendorDetail | null> {
  const mask = opts.maskBank === true;
  const [row] = await listVendorMasterRows({ ids: [id], maskBank: mask });
  if (!row) return null;
  const [extra] = rowsOf<{ tallyData: string; asImported: string }>(
    await db.execute(sql`select tally_data::text as "tallyData", as_imported::text as "asImported" from vendor_masters where id = ${id}::uuid`),
  );
  const contacts = rowsOf<VendorContactRow>(
    await db.execute(sql`select id::text as "id", name, mobile, phone, fax, email, email_cc as "emailCc", designation, is_primary as "isPrimary"
      from vendor_contacts where vendor_master_id = ${id}::uuid ${ORDER}`),
  );
  const addresses = rowsOf<VendorAddressRow>(
    await db.execute(sql`select id::text as "id", label, line1, line2, line3, line4, line5, city, pin_code as "pinCode", country, is_primary as "isPrimary"
      from vendor_addresses where vendor_master_id = ${id}::uuid ${ORDER}`),
  );
  const banks = rowsOf<VendorBankRow>(
    await db.execute(sql`select id::text as "id", account_name as "accountName", bank_name as "bankName", account_no as "accountNo", ifsc, branch, is_primary as "isPrimary"
      from vendor_bank_accounts where vendor_master_id = ${id}::uuid ${ORDER}`),
  ).map((b) => (mask ? { ...b, accountNo: maskAccountNo(b.accountNo) } : b));
  const bankHistory = mask
    ? []
    : rowsOf<Omit<VendorBankEventRow, "oldValue" | "newValue"> & { oldValue: string | null; newValue: string | null }>(
        await db.execute(sql`select ev.id::text as "id", ev.action, ev.source, ev.old_value::text as "oldValue", ev.new_value::text as "newValue",
            e.name as "changedByName", ${iso("ev.changed_at")} as "changedAt"
          from vendor_bank_account_events ev left join employees e on e.id = ev.changed_by_id
          where ev.vendor_master_id = ${id}::uuid order by ev.changed_at desc limit 200`),
      ).map((ev) => ({ ...ev, oldValue: ev.oldValue ? parseObjectLoose(ev.oldValue) : null, newValue: ev.newValue ? parseObjectLoose(ev.newValue) : null }));
  const documents = rowsOf<{ type: string; n: number }>(
    await db.execute(sql`select document_type as "type", count(*)::int as "n" from tally_documents where vendor_master_id = ${id}::uuid group by document_type`),
  );
  const [lines] = rowsOf<{ n: number }>(await db.execute(sql`select count(*)::int as "n" from tally_outstanding_lines where vendor_master_id = ${id}::uuid`));
  return {
    row,
    tallyData: parseObject(extra?.tallyData),
    asImported: parseObject(extra?.asImported),
    contacts,
    addresses,
    banks,
    bankHistory,
    documents,
    outstandingLines: lines?.n ?? 0,
  };
}

function parseObjectLoose(text: string): Record<string, string | boolean | null> {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string | boolean | null>) : {};
  } catch {
    return {};
  }
}

/** The open "Not a duplicate" marks on vendors. */
export async function listVendorDuplicateReviews(): Promise<DuplicateReview[]> {
  return rowsOf<DuplicateReview>(
    await db.execute(sql`select r.id::text as "id", r.kind, r.group_key as "groupKey", r.member_ids::text[] as "memberIds",
        e.name as "markedByName", ${iso("r.marked_at")} as "markedAt"
      from vendor_duplicate_reviews r left join employees e on e.id = r.marked_by_id
      where r.undone_at is null order by r.marked_at desc`),
  );
}

/** Which of these GSTINs (cleaned) a customer in the Customer Master has. */
export async function customerGstinsAmong(gstins: readonly string[]): Promise<string[]> {
  if (gstins.length === 0) return [];
  const list = sql.join(
    gstins.map((g) => sql`${g}`),
    sql`, `,
  );
  const rows = rowsOf<{ g: string }>(
    await db.execute(sql`select distinct upper(regexp_replace(gstin, '\\s+', '', 'g')) as "g" from customer_masters
      where kyc_stage = 'complete' and gstin is not null and upper(regexp_replace(gstin, '\\s+', '', 'g')) in (${list})`),
  );
  return rows.map((r) => r.g);
}
