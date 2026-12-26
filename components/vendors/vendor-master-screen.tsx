"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, Power } from "lucide-react";
import type { VendorMasterRow } from "@/lib/queries/vendor-master";
import { createVendor, deleteVendors, setVendorsActive } from "@/app/(masters)/master-setup/vendor-master/actions";
import { DataTable, Dash, type Column, type FilterDef, type SortDef } from "@/components/admin/master/data-table";
import { InlineNumber, InlineSelect, InlineText, type SaveResult } from "@/components/admin/master/inline-edit";
import { ViewSwitch } from "@/components/admin/master/view-switch";
import { CodeCell, StatusCell } from "@/components/masters/row-menu";
import { RecordEditDialog, type EditValues } from "@/components/forms/kyc/record-edit-dialog";
import { KYC_ACCENT, KYC_ACCENT_SOFT } from "@/components/forms/kyc/fields";
import { CenterDialog } from "@/components/ui/center-dialog";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { GST_STATES } from "@/lib/masters/gstin";
import { findDuplicateGroups, isFlagged, type DuplicateKind, type DuplicateReview } from "@/lib/masters/customer-duplicates";
import { VENDOR_FIELD } from "@/lib/vendors/vendor-fields";
import { vendorDuplicateKey } from "@/lib/vendors/vendor-keys";
import { VENDOR_MISSING_FIELDS, VENDOR_MISSING_LABEL, gstinPending, vendorMissingFields, type VendorMissingKey } from "@/lib/vendors/vendor-missing";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import { VendorCards, type VendorCardKey } from "./vendor-cards";
import { AlsoCustomerLabel, VendorDuplicateBadges, VendorDuplicateDialog } from "./vendor-duplicates";
import { VendorDetailsDialog } from "./vendor-details";
import { VendorGrid } from "./vendor-grid";
import { VendorBulkImport } from "./vendor-bulk-import";
import { VendorTemplateMenu } from "./vendor-template-menu";
import { changedValues, checkVendorDialog, vendorEditFields, vendorValues } from "./vendor-edit";
import { useVendorSave } from "./use-vendor-save";

function MissingCell({ missing }: { missing: readonly VendorMissingKey[] }) {
  if (missing.length === 0)
    return (
      <span className="text-ink-muted" style={{ fontSize: 12 }}>
        Complete
      </span>
    );
  return (
    <span
      className="inline-flex items-center rounded-pill px-2 h-[20px] text-[11px] font-bold whitespace-nowrap border"
      style={{ background: "var(--color-amber-bg)", color: "var(--color-amber-deep)", borderColor: "color-mix(in srgb, var(--color-amber) 45%, transparent)" }}
      title={`Missing: ${missing.map((k) => VENDOR_MISSING_LABEL[k]).join(", ")}`}
    >
      {missing.length} missing
    </span>
  );
}

/** The column each tracked field shows in, for shading it when it is missing. */
const MISSING_BY_COLUMN: Record<string, VendorMissingKey> = {
  gstin: "gstin",
  panNo: "panNo",
  gstRegistrationType: "gstRegistrationType",
  state: "state",
  creditDays: "creditDays",
  contactName: "contactName",
  mobile: "mobileOrPhone",
  phone: "mobileOrPhone",
  email: "email",
  line1: "address",
  city: "city",
  pinCode: "pinCode",
  bankName: "bankName",
  accountNo: "accountNo",
  ifsc: "ifsc",
};
const MISSING_CELL: React.CSSProperties = { background: "var(--color-amber-bg)", boxShadow: "inset 3px 0 0 var(--color-amber)" };

const CARD_FILTERS: Record<VendorCardKey, { missing: string; duplicate: string }> = {
  total: { missing: "", duplicate: "" },
  dupGstin: { missing: "", duplicate: "gstin" },
  dupName: { missing: "", duplicate: "name" },
  gstinPending: { missing: "gstin", duplicate: "" },
  incomplete: { missing: "any", duplicate: "" },
};

const NO_REVIEWS: DuplicateReview[] = [];
const ymd = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/**
 * Vendor Master — every vendor, in Table and Grid views, as the Customer Master. Admins add, edit, import and
 * deactivate here (every action checks admin again on the server). `readOnly` is the view-only screen the other Forms
 * users see at /forms/vendor-master: nothing can be changed and bank account numbers are hidden.
 */
export function VendorMasterScreen({
  rows: serverRows,
  reviews: serverReviews = NO_REVIEWS,
  gstTypes,
  paymentTerms,
  readOnly = false,
  title = "Vendor Master",
}: {
  rows: VendorMasterRow[];
  reviews?: DuplicateReview[];
  gstTypes: string[];
  paymentTerms: string[];
  readOnly?: boolean;
  title?: string;
}) {
  const router = useRouter();
  const [savedRows, setSavedRows] = React.useState<ReadonlyMap<string, VendorMasterRow>>(() => new Map());
  const [added, setAdded] = React.useState<VendorMasterRow[]>([]);
  const rows = React.useMemo(() => {
    const ids = new Set(serverRows.map((r) => r.id));
    const merged = serverRows.map((r) => {
      const mine = savedRows.get(r.id);
      return mine && mine.updatedAt > r.updatedAt ? mine : r;
    });
    return [...merged, ...added.filter((a) => !ids.has(a.id))];
  }, [serverRows, savedRows, added]);
  const byId = React.useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);

  const [view, setView] = React.useState<"table" | "grid">("table");
  const [viewRows, setViewRows] = React.useState<VendorMasterRow[]>(rows);
  const viewIds = React.useMemo(() => viewRows.map((r) => r.id), [viewRows]);
  const [editing, setEditing] = React.useState<VendorMasterRow | null>(null);
  const [editBase, setEditBase] = React.useState<VendorMasterRow | null>(null);
  const openEditor = (row: VendorMasterRow | null) => {
    setEditing(row);
    setEditBase(row);
  };
  const [creating, setCreating] = React.useState(false);
  const [confirmGstin, setConfirmGstin] = React.useState<{ values: EditValues; message: string } | null>(null);
  const [details, setDetails] = React.useState<VendorMasterRow | null>(null);

  const [marked, setMarked] = React.useState<DuplicateReview[]>([]);
  const [undone, setUndone] = React.useState<ReadonlySet<string>>(() => new Set());
  const reviews = React.useMemo(() => {
    const seen = new Set<string>();
    return [...marked, ...serverReviews].filter((r) => {
      if (seen.has(r.id) || undone.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  }, [marked, serverReviews, undone]);
  const duplicates = React.useMemo(() => findDuplicateGroups(rows, reviews, vendorDuplicateKey), [rows, reviews]);
  const missingById = React.useMemo(() => new Map(rows.map((r) => [r.id, vendorMissingFields(r)])), [rows]);

  const [filterValues, setFilterValues] = React.useState<Record<string, string>>({});
  const cardCounts = React.useMemo(() => {
    const counts: Record<VendorCardKey, number> = { total: rows.length, dupGstin: 0, dupName: 0, gstinPending: 0, incomplete: 0 };
    for (const r of rows) {
      const flags = duplicates.byId.get(r.id);
      if (isFlagged(flags, "gstin")) counts.dupGstin++;
      if (isFlagged(flags, "name")) counts.dupName++;
      if (gstinPending(r)) counts.gstinPending++;
      if ((missingById.get(r.id) ?? []).length > 0) counts.incomplete++;
    }
    return counts;
  }, [rows, duplicates, missingById]);
  const activeCard = (Object.keys(CARD_FILTERS) as VendorCardKey[]).find((k) => CARD_FILTERS[k].missing === (filterValues.missing ?? "") && CARD_FILTERS[k].duplicate === (filterValues.duplicate ?? "")) ?? null;

  const [comparing, setComparing] = React.useState<{ kind: DuplicateKind; key: string } | null>(null);
  const compareGroup = comparing ? (duplicates.groups.find((g) => g.kind === comparing.kind && g.key === comparing.key) ?? null) : null;
  if (comparing && !compareGroup && !editing) setComparing(null);

  const keepRow = React.useCallback((row: VendorMasterRow) => setSavedRows((m) => new Map(m).set(row.id, row)), []);
  const saveRow = useVendorSave(vendorValues, keepRow);
  const patch = React.useCallback(
    async (row: VendorMasterRow, changes: EditValues): Promise<SaveResult> => {
      try {
        const res = await saveRow(row, changes);
        return res.ok ? { ok: true } : { ok: false, error: res.error };
      } catch {
        return { ok: false, error: "Couldn't reach the server. Try again in a moment." };
      }
    },
    [saveRow],
  );

  /* ── Columns ── */
  const plain = (key: string, header: string, width: number, pick: (r: VendorMasterRow) => string | null, hidden = true): Column<VendorMasterRow> => ({
    key,
    header,
    width,
    defaultHidden: hidden,
    render: (r) => pick(r) || <Dash />,
    value: (r) => pick(r) ?? "",
  });
  const shade = (key: string) => (MISSING_BY_COLUMN[key] ? (r: VendorMasterRow) => ((missingById.get(r.id) ?? []).includes(MISSING_BY_COLUMN[key]!) ? MISSING_CELL : undefined) : undefined);
  /** A main field, typed into where it sits (admins), or read (the view-only screen). */
  const field = (key: string, header: string, width: number, hidden = true): Column<VendorMasterRow> => {
    const f = VENDOR_FIELD.get(key)!;
    const read = (r: VendorMasterRow) => {
      const v = (r as unknown as Record<string, unknown>)[key];
      return v === null || v === undefined || v === "" ? null : String(v);
    };
    const col: Column<VendorMasterRow> = { key, header, width, defaultHidden: hidden, value: (r) => read(r) ?? "", cellStyle: shade(key) };
    if (readOnly || f.readOnly) return { ...col, render: (r) => read(r) || <Dash /> };
    if (f.kind === "int")
      return { ...col, render: (r) => <InlineNumber value={r.creditDays} field={header} rowLabel={r.name} step={15} onSave={(next) => patch(r, { [key]: next === null ? "" : String(next) })} /> };
    if (f.kind === "state" || f.kind === "gstType")
      return {
        ...col,
        render: (r) => (
          <InlineSelect value={read(r)} options={f.kind === "state" ? GST_STATES : gstTypes} field={header} rowLabel={r.name} accent={KYC_ACCENT} accentSoft={KYC_ACCENT_SOFT} onSave={(next) => patch(r, { [key]: next ?? "" })} />
        ),
      };
    return { ...col, render: (r) => <InlineText value={read(r)} field={header} rowLabel={r.name} maxLength={f.max} suggestions={key === "paymentTerms" ? paymentTerms : undefined} onSave={(next) => patch(r, { [key]: next ?? "" })} /> };
  };

  const columns: Column<VendorMasterRow>[] = [
    {
      key: "name",
      header: "Vendor",
      width: 250,
      render: (r) => (
        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <strong className="text-ink-strong">{r.name}</strong>
          <VendorDuplicateBadges flags={duplicates.byId.get(r.id)} onOpen={(g) => setComparing({ kind: g.kind, key: g.key })} />
          {r.alsoCustomer && <AlsoCustomerLabel />}
        </span>
      ),
      value: (r) => r.name,
    },
    { key: "code", header: "Vendor Code", width: 110, render: (r) => (r.code ? <CodeCell>{r.code}</CodeCell> : <Dash />), value: (r) => r.code ?? "" },
    { key: "missing", header: "Missing", width: 110, render: (r) => <MissingCell missing={missingById.get(r.id) ?? []} />, value: (r) => (missingById.get(r.id) ?? []).length },
    field("gstin", "GSTIN", 170, false),
    field("state", "State", 160, false),
    field("contactName", "Contact Name", 170, false),
    field("mobile", "Mobile", 140, false),
    field("phone", "Phone", 140, false),
    field("creditDays", "Credit Days", 120, false),
    { key: "isActive", header: "Status", width: 100, render: (r) => <StatusCell active={r.isActive} />, value: (r) => (r.isActive ? "Active" : "Inactive") },
    { key: "createdAt", header: "Created", width: 110, render: (r) => fmtDate(r.createdAt) || <Dash />, value: (r) => ymd(r.createdAt) },
    /* In the Columns menu */
    plain("tallyGuid", "Tally ID", 220, (r) => r.tallyGuid),
    field("otherGstin", "Other GSTIN", 170),
    field("gstRegistrationType", "GST Registration Type", 170),
    field("panNo", "PAN", 130),
    field("tinNo", "TIN", 130),
    field("msmeNo", "MSME No", 140),
    field("paymentTerms", "Payment Terms", 150),
    field("tallyGroup", "Tally Group", 160),
    field("mailingName", "Mailing Name", 200),
    field("alias", "Alias", 150),
    field("website", "Website", 180),
    field("notes", "Notes", 220),
    field("fax", "Fax", 130),
    field("email", "Email", 200),
    field("emailCc", "Email CC", 220),
    field("line1", "Address Line 1", 220),
    field("line2", "Address Line 2", 200),
    field("line3", "Address Line 3", 180),
    field("line4", "Address Line 4", 180),
    field("line5", "Address Line 5", 180),
    field("city", "City", 140),
    field("pinCode", "Pin Code", 110),
    field("country", "Country", 120),
    field("accountName", "Bank Account Name", 190),
    field("bankName", "Bank Name", 170),
    readOnly ? plain("accountNo", "Account No", 160, (r) => r.accountNo) : field("accountNo", "Account No", 160),
    field("ifsc", "IFSC", 130),
    plain("contactCount", "Contacts", 90, (r) => String(r.contactCount)),
    plain("addressCount", "Addresses", 90, (r) => String(r.addressCount)),
    plain("bankCount", "Bank accounts", 110, (r) => String(r.bankCount)),
    plain("tallyFieldCount", "Other Tally fields", 130, (r) => String(r.tallyFieldCount)),
    plain("batch", "Import batch", 220, (r) => (r.batchKind ? `${r.batchKind === "vendor" ? "Bulk Import" : "Tally"} · ${r.batchFile ?? ""}` : "New vendor")),
    plain("importedOn", "Imported on", 120, (r) => (r.batchAt ? fmtDate(r.batchAt) : null)),
    plain("updatedBy", "Last edited by", 170, (r) => (r.updatedByName ? `${r.updatedByName}, ${fmtDateTime(r.updatedAt)}` : null)),
    plain("usedBy", "Used by documents", 140, (r) => (r.usedBy > 0 ? r.usedBy.toLocaleString("en-IN") : "None")),
  ];

  const batchOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (r.batchId && !seen.has(r.batchId)) seen.set(r.batchId, `${r.batchKind === "vendor" ? "Bulk Import" : "Tally Data Import"} · ${r.batchFile ?? "file"} · ${fmtDate(r.batchAt)}`);
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => b.label.localeCompare(a.label));
  }, [rows]);
  const dateOptions = React.useMemo(() => {
    const days = new Set(rows.map((r) => ymd(r.batchAt)).filter(Boolean));
    return [...days].sort().reverse().map((d) => ({ value: d, label: fmtDate(`${d}T12:00:00Z`) }));
  }, [rows]);

  const filters: FilterDef<VendorMasterRow>[] = [
    { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }], matches: (r, v) => (v === "active" ? r.isActive : !r.isActive) },
    { key: "state", label: "State", options: [...new Set(rows.map((r) => r.state).filter((s): s is string => Boolean(s)))].sort().map((s) => ({ value: s, label: s })), matches: (r, v) => r.state === v },
    { key: "gstin", label: "GSTIN", options: [{ value: "with", label: "With GSTIN" }, { value: "without", label: "Without GSTIN" }, { value: "pending", label: "GSTIN pending" }], matches: (r, v) => (v === "with" ? Boolean(r.gstin) : v === "without" ? !r.gstin : gstinPending(r)) },
    {
      key: "missing",
      label: "Missing field",
      options: [{ value: "any", label: "Any (incomplete)" }, ...VENDOR_MISSING_FIELDS.map((f) => ({ value: f.key, label: f.label }))],
      matches: (r, v) => {
        const m = missingById.get(r.id) ?? [];
        return v === "any" ? m.length > 0 : m.includes(v as VendorMissingKey);
      },
    },
    {
      key: "duplicate",
      label: "Duplicate",
      options: [{ value: "any", label: "Any duplicate" }, { value: "gstin", label: "Duplicate GSTIN" }, { value: "name", label: "Possible duplicate" }, { value: "reviewed", label: "Marked not a duplicate" }, { value: "customer", label: "Also a customer" }],
      matches: (r, v) => {
        if (v === "customer") return r.alsoCustomer;
        const flags = duplicates.byId.get(r.id);
        if (v === "gstin" || v === "name") return isFlagged(flags, v);
        if (v === "reviewed") return Boolean(flags?.gstin?.review || flags?.name?.review);
        return isFlagged(flags);
      },
    },
    { key: "batch", label: "Import batch", options: batchOptions, matches: (r, v) => r.batchId === v },
    { key: "importDate", label: "Import date", options: dateOptions, matches: (r, v) => ymd(r.batchAt) === v },
  ];

  const sorts: SortDef<VendorMasterRow>[] = [
    { value: "name", label: "Vendor A–Z", compare: (a, b) => a.name.localeCompare(b.name) },
    { value: "name_desc", label: "Vendor Z–A", compare: (a, b) => b.name.localeCompare(a.name) },
    { value: "code", label: "Vendor Code", compare: (a, b) => (a.code ?? "~").localeCompare(b.code ?? "~", undefined, { numeric: true }) },
    { value: "newest", label: "Newest First", compare: (a, b) => b.createdAt.localeCompare(a.createdAt) },
    { value: "oldest", label: "Oldest First", compare: (a, b) => a.createdAt.localeCompare(b.createdAt) },
    { value: "missing", label: "Most missing", compare: (a, b) => (missingById.get(b.id)?.length ?? 0) - (missingById.get(a.id)?.length ?? 0) },
  ];

  async function saveFromDialog(values: EditValues, next = false): Promise<SaveResult> {
    if (!editing) return { ok: true };
    const changes = changedValues(values, vendorValues(editing));
    const at = viewRows.findIndex((r) => r.id === editing.id);
    const following = next && at >= 0 ? (viewRows[at + 1] ?? null) : null;
    if (Object.keys(changes).length > 0) {
      const res = await saveRow(editing, changes, editBase ?? editing);
      if (!res.ok) {
        if (res.conflict && res.row) setEditBase(res.row);
        return { ok: false, error: res.error };
      }
    }
    if (next) {
      if (following) openEditor(byId.get(following.id) ?? following);
      else {
        toast.success("That was the last vendor in this list.");
        openEditor(null);
      }
    }
    return { ok: true };
  }

  async function create(values: EditValues, confirm = false): Promise<SaveResult> {
    const filled = Object.fromEntries(Object.entries(values).filter(([k, v]) => k !== "isActive" && v !== ""));
    try {
      const res = await createVendor({ values: filled, confirmGstin: confirm });
      if (!res.ok) {
        if (res.gstinOwners && res.gstinOwners.length > 0) {
          setConfirmGstin({ values, message: res.error });
          return { ok: false, error: "Confirm the GSTIN below to save." };
        }
        return { ok: false, error: res.error };
      }
      if (res.row) setAdded((a) => [...a, res.row!]);
      toast.success(`Saved as ${res.code}.`);
      setCreating(false);
      setConfirmGstin(null);
      router.refresh();
      return { ok: true };
    } catch {
      return { ok: false, error: "Couldn't reach the server. Try again in a moment." };
    }
  }

  async function removeSelected(selected: VendorMasterRow[]) {
    try {
      const res = await deleteVendors(selected.map((r) => r.id));
      if (!res.ok) {
        toast.error(res.error);
        return { ok: false as const, error: res.error };
      }
      toast.success(`${res.count} vendor${res.count === 1 ? "" : "s"} deleted.`);
      router.refresh();
      return { ok: true as const };
    } catch {
      return { ok: false as const, error: "Couldn't reach the server. Try again in a moment." };
    }
  }

  async function setActive(selected: VendorMasterRow[], active: boolean, clear?: () => void) {
    try {
      const res = await setVendorsActive({ ids: selected.map((r) => r.id), active });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${res.count} vendor${res.count === 1 ? "" : "s"} ${active ? "activated" : "deactivated"}.`);
      clear?.();
      router.refresh();
    } catch {
      toast.error("Couldn't reach the server. Try again in a moment.");
    }
  }

  const viewSwitch = <ViewSwitch view={view} onChange={setView} accent={KYC_ACCENT} />;
  const options = { gstTypes, paymentTerms };

  if (view === "grid" && !readOnly) {
    return (
      <VendorGrid
        rows={rows}
        gstTypes={gstTypes}
        paymentTerms={paymentTerms}
        toolbar={viewSwitch}
        saveChanges={async (row, changes) => {
          const res = await saveRow(row, changes);
          return res.ok ? { ok: true } : { ok: false, error: res.error };
        }}
      />
    );
  }

  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        filters={filters}
        sorts={sorts}
        title={title}
        tintHeader
        countNoun="vendors"
        searchPlaceholder="Search vendor, code, GSTIN, contact…"
        csvName="vendor-master"
        exportLabel="Export"
        selectAllColumns
        extraActions={
          <Link href={FORMS_ROUTES.tallyImport} className="shrink-0 inline-flex items-center gap-1 rounded-pill px-2 h-8 text-[11.5px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap hover:border-hairline-strong hover:text-ink-strong">
            Tally Data Import
          </Link>
        }
        selectable
        rowDetail
        selectionActions={
          readOnly
            ? undefined
            : ({ rows: selected, clear }) => {
                const activating = selected.every((r) => !r.isActive);
                return (
                  <button type="button" onClick={() => void setActive(selected, activating, clear)} className="inline-flex items-center gap-1.5 rounded-pill px-3 h-8 text-[13px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap">
                    <Power size={14} strokeWidth={2.3} />
                    {activating ? "Activate" : "Deactivate"}
                  </button>
                );
              }
        }
        onBulkDelete={readOnly ? undefined : removeSelected}
        deleteNoun="vendor"
        onEdit={readOnly ? undefined : (row) => openEditor(row)}
        onToggleActive={readOnly ? undefined : (row) => void setActive([row], !row.isActive)}
        actions={(row) => (
          <button type="button" onClick={() => setDetails(row)} title="Vendor details: contacts, addresses, bank accounts and every Tally field" className="inline-flex items-center gap-1 rounded-pill px-2.5 h-7 text-[12px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap hover:border-hairline-strong hover:text-ink-strong">
            <Eye size={13} strokeWidth={2.3} />
            Details
          </button>
        )}
        rowDetailTitle={(r) => r.name}
        onNew={readOnly ? undefined : () => setCreating(true)}
        newLabel="New vendor"
        accent={KYC_ACCENT}
        fullscreen
        headerActions={
          readOnly ? undefined : (
            <>
              {viewSwitch}
              <VendorTemplateMenu ids={viewIds} />
              <VendorBulkImport gstTypes={gstTypes} />
            </>
          )
        }
        onRowsView={setViewRows}
        filterValues={filterValues}
        onFilterValuesChange={setFilterValues}
        aboveTable={<VendorCards counts={cardCounts} active={activeCard} accent={KYC_ACCENT} onPick={(k) => setFilterValues((v) => ({ ...v, ...CARD_FILTERS[k] }))} />}
        emptyTitle="No vendors yet."
        emptySub={readOnly ? "Vendors appear here once an admin adds or imports them." : "Add one with New vendor, or bring your list in with Bulk Import or Tally Data Import."}
      />

      {compareGroup && !editing && (
        <VendorDuplicateDialog
          group={compareGroup}
          rows={compareGroup.memberIds.map((id) => byId.get(id)).filter((r): r is VendorMasterRow => Boolean(r))}
          readOnly={readOnly}
          onEdit={(row) => openEditor(row)}
          onMarked={(review) => setMarked((all) => [review, ...all])}
          onUndone={(id) => setUndone((all) => new Set(all).add(id))}
          onClose={() => setComparing(null)}
        />
      )}

      {editing && (
        <RecordEditDialog
          key={editing.id}
          title={`Edit ${editing.name}`}
          fields={vendorEditFields(options)}
          initial={vendorValues(editing)}
          onSave={(values) => saveFromDialog(values)}
          onSaveAndNext={(values) => saveFromDialog(values, true)}
          check={(values) => checkVendorDialog(values, vendorValues(editing), { rows, selfId: editing.id, gstTypes, isNew: false })}
          note={editBase ? (editBase.updatedByName ? `Last edited by ${editBase.updatedByName}, ${fmtDateTime(editBase.updatedAt)}` : `Last changed ${fmtDateTime(editBase.updatedAt)}`) : undefined}
          onClose={() => openEditor(null)}
        />
      )}

      {creating && (
        <RecordEditDialog
          title="New vendor"
          fields={vendorEditFields(options, { withStatus: false })}
          initial={{}}
          onSave={(values) => create(values)}
          check={(values) => checkVendorDialog(values, {}, { rows, selfId: null, gstTypes, isNew: true })}
          note="The vendor code is given when you save. Only Vendor name is required, and GSTIN unless the GST Registration Type is Unregistered or Consumer."
          onClose={() => {
            setCreating(false);
            setConfirmGstin(null);
          }}
        />
      )}

      {confirmGstin && (
        <CenterDialog
          open
          title="Same GSTIN as another vendor"
          subtitle={confirmGstin.message}
          accentBar="var(--color-red)"
          width={520}
          onClose={() => setConfirmGstin(null)}
          footer={
            <>
              <button type="button" onClick={() => setConfirmGstin(null)} className="inline-flex items-center rounded-chip px-3.5 h-10 text-[14px] font-semibold text-ink-soft bg-surface-card border border-hairline">
                Go back
              </button>
              <button
                type="button"
                onClick={() => void create(confirmGstin.values, true).then((r) => !r.ok && toast.error(r.error))}
                className="inline-flex items-center rounded-chip px-3.5 h-10 text-[14px] font-semibold text-white"
                style={{ background: KYC_ACCENT }}
              >
                Save anyway
              </button>
            </>
          }
        >
          <p className="text-ink-strong" style={{ fontSize: 13.5 }}>
            Both vendors will carry a Duplicate GSTIN badge until one is corrected. Purchase documents with this GSTIN will not link to a vendor automatically meanwhile.
          </p>
        </CenterDialog>
      )}

      {details && <VendorDetailsDialog vendorId={details.id} title={details.name} readOnly={readOnly} onClose={() => setDetails(null)} onRow={keepRow} />}
    </>
  );
}
