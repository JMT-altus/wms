"use client";

import * as React from "react";
import { toast } from "sonner";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import type { VendorAddressRow, VendorBankRow, VendorContactRow, VendorDetail, VendorMasterRow } from "@/lib/queries/vendor-master";
import { getVendorDetails, removeVendorChild, saveVendorChanges, saveVendorChild, viewVendorDetails } from "@/app/(masters)/master-setup/vendor-master/actions";
import { CenterDialog } from "@/components/ui/center-dialog";
import { Toggle } from "@/components/admin/master/drawer";
import { InlineText } from "@/components/admin/master/inline-edit";
import { RecordEditDialog, type EditField, type EditValues } from "@/components/forms/kyc/record-edit-dialog";
import { KYC_ACCENT } from "@/components/forms/kyc/fields";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { VENDOR_TALLY_HEADINGS } from "@/lib/vendors/tally-headings";
import { MAIN_TALLY_HEADINGS, MAX_TALLY_VALUE, childFieldList, creditDaysText, tallyKey, type VendorChildKind } from "@/lib/vendors/vendor-fields";
import { changedValues } from "./vendor-edit";

/** The Tally headings that are not main fields: the ones "All Tally fields" lists. */
const OTHER_HEADINGS = VENDOR_TALLY_HEADINGS.filter((h) => !MAIN_TALLY_HEADINGS.has(h));

const SMALL_BTN = "inline-flex items-center gap-1 rounded-pill px-2.5 h-7 text-[12px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap hover:border-hairline-strong hover:text-ink-strong disabled:opacity-50";

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-section border border-hairline bg-surface-card p-3.5">
      <div className="flex items-center gap-2 mb-2">
        <h3 className="font-bold text-ink-strong mr-auto" style={{ fontSize: 14 }}>
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

const show = (v: string | null | undefined) => (v && v.trim() ? v : <span className="text-ink-muted">—</span>);

type ChildRow = VendorContactRow | VendorAddressRow | VendorBankRow;
const NOUN: Record<VendorChildKind, string> = { contact: "contact", address: "address", bank: "bank account" };

/** One vendor in full: everything saved, the records it has several of, its other Tally fields, and history. */
export function VendorDetailsPanel({ detail, readOnly, onDetail, onRow }: { detail: VendorDetail; readOnly: boolean; onDetail: (d: VendorDetail) => void; onRow?: (row: VendorMasterRow) => void }) {
  const v = detail.row;
  const [editing, setEditing] = React.useState<{ kind: VendorChildKind; row: ChildRow | null } | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [showEmpty, setShowEmpty] = React.useState(false);

  async function refresh() {
    const res = await getVendorDetails(v.id);
    if (res.ok) {
      onDetail(res.detail);
      onRow?.(res.detail.row);
    }
  }

  async function remove(kind: VendorChildKind, id: string) {
    setBusy(true);
    try {
      const res = await removeVendorChild({ vendorId: v.id, kind, id });
      if (!res.ok) return void toast.error(res.error);
      onDetail(res.detail);
      onRow?.(res.detail.row);
      toast.success(`The ${NOUN[kind]} was removed.`);
    } catch {
      toast.error("Couldn't reach the server. Try again in a moment.");
    } finally {
      setBusy(false);
      setConfirmRemove(null);
    }
  }

  async function makePrimary(kind: VendorChildKind, id: string) {
    setBusy(true);
    try {
      const res = await saveVendorChild({ vendorId: v.id, kind, id, changes: {}, makePrimary: true });
      if (!res.ok) return void toast.error(res.error);
      onDetail(res.detail);
      onRow?.(res.detail.row);
    } catch {
      toast.error("Couldn't reach the server. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const childActions = (kind: VendorChildKind, row: ChildRow) =>
    readOnly ? null : (
      <span className="inline-flex gap-1">
        <button type="button" className={SMALL_BTN} onClick={() => setEditing({ kind, row })}>
          <Pencil size={12} strokeWidth={2.3} />
          Edit
        </button>
        {!row.isPrimary && (
          <button type="button" className={SMALL_BTN} disabled={busy} onClick={() => void makePrimary(kind, row.id)} title="Show this one in the list, and edit it there">
            <Star size={12} strokeWidth={2.3} />
            Make primary
          </button>
        )}
        <button type="button" className={SMALL_BTN} disabled={busy} onClick={() => (confirmRemove === row.id ? void remove(kind, row.id) : setConfirmRemove(row.id))} style={confirmRemove === row.id ? { color: "var(--color-red-deep)", borderColor: "var(--color-red)" } : undefined}>
          <Trash2 size={12} strokeWidth={2.3} />
          {confirmRemove === row.id ? "Click again to remove" : "Remove"}
        </button>
      </span>
    );
  const addButton = (kind: VendorChildKind) =>
    readOnly ? null : (
      <button type="button" className={SMALL_BTN} onClick={() => setEditing({ kind, row: null })}>
        <Plus size={12} strokeWidth={2.3} />
        Add {NOUN[kind]}
      </button>
    );
  const primaryMark = (p: boolean) => (p ? <span className="ml-1.5 rounded-pill px-1.5 text-[10.5px] font-bold" style={{ background: "var(--color-surface-soft)", color: "var(--color-ink-soft)" }}>Primary</span> : null);

  const tallyRows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = OTHER_HEADINGS.map((h) => ({ heading: h, value: detail.tallyData[h] ?? "" })).filter((r) => (showEmpty || r.value !== "") && (!q || r.heading.toLowerCase().includes(q) || r.value.toLowerCase().includes(q)));
    return list.sort((a, b) => Number(b.value !== "") - Number(a.value !== ""));
  }, [detail.tallyData, query, showEmpty]);
  const filledTally = Object.values(detail.tallyData).filter((x) => x !== "").length;

  async function saveTally(heading: string, next: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
    const key = tallyKey(heading);
    try {
      const res = await saveVendorChanges({ id: v.id, changes: { [key]: next ?? "" }, base: { [key]: detail.tallyData[heading] ?? "" } });
      if (!res.ok) {
        if (res.conflict) await refresh();
        return { ok: false, error: res.error };
      }
      await refresh();
      return { ok: true };
    } catch {
      return { ok: false, error: "Couldn't reach the server. Try again in a moment." };
    }
  }

  const facts: [string, React.ReactNode][] = [
    ["Vendor Code", v.code],
    ["Tally ID", v.tallyGuid],
    ["GSTIN", v.gstin],
    ["Other GSTIN", v.otherGstin],
    ["GST Registration Type", v.gstRegistrationType],
    ["PAN", v.panNo],
    ["TIN", v.tinNo],
    ["MSME No", v.msmeNo],
    ["State", v.state],
    ["Credit Days", v.creditDays === null ? null : creditDaysText(v.creditDays)],
    ["Payment Terms", v.paymentTerms],
    ["Tally Group", v.tallyGroup],
    ["Mailing Name", v.mailingName],
    ["Alias", v.alias],
    ["Website", v.website],
    ["Notes", v.notes],
    ["Status", v.isActive ? "Active" : "Inactive"],
    ["Added by", v.batchKind === "vendor" ? `Bulk Import · ${v.batchFile ?? "file"}` : v.batchKind === "tally" ? `Tally Data Import · ${v.batchFile ?? "file"}` : "New vendor"],
    ["Created", fmtDateTime(v.createdAt)],
    ["Last edited", v.updatedByName ? `${v.updatedByName}, ${fmtDateTime(v.updatedAt)}` : fmtDateTime(v.updatedAt)],
  ];

  return (
    <div className="flex flex-col gap-3">
      <Section title="Vendor">
        <dl className="grid gap-x-4 gap-y-1.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", fontSize: 13 }}>
          {facts.map(([k, val]) => (
            <div key={k}>
              <dt className="text-ink-muted font-semibold" style={{ fontSize: 11.5 }}>
                {k}
              </dt>
              <dd className="text-ink-strong break-words">{typeof val === "string" || val === null ? show(val as string | null) : val}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title={`Contacts (${detail.contacts.length})`} aside={addButton("contact")}>
        <ChildTable
          rows={detail.contacts}
          cols={[
            ["Name", (r) => <>{show(r.name)}{primaryMark(r.isPrimary)}</>],
            ["Designation", (r) => show(r.designation)],
            ["Mobile", (r) => show(r.mobile)],
            ["Phone", (r) => show(r.phone)],
            ["Fax", (r) => show(r.fax)],
            ["Email", (r) => show(r.email)],
            ["Email CC", (r) => show(r.emailCc)],
          ]}
          actions={(r) => childActions("contact", r)}
          empty="No contacts."
        />
      </Section>

      <Section title={`Addresses (${detail.addresses.length})`} aside={addButton("address")}>
        <ChildTable
          rows={detail.addresses}
          cols={[
            ["Address", (r) => <>{show([r.line1, r.line2, r.line3, r.line4, r.line5].filter((x) => x && x.trim()).join(", "))}{primaryMark(r.isPrimary)}</>],
            ["Label", (r) => show(r.label)],
            ["City", (r) => show(r.city)],
            ["Pin Code", (r) => show(r.pinCode)],
            ["Country", (r) => show(r.country)],
          ]}
          actions={(r) => childActions("address", r)}
          empty="No addresses."
        />
      </Section>

      <Section title={`Bank accounts (${detail.banks.length})`} aside={addButton("bank")}>
        <ChildTable
          rows={detail.banks}
          cols={[
            ["Account name", (r) => <>{show(r.accountName)}{primaryMark(r.isPrimary)}</>],
            ["Bank", (r) => show(r.bankName)],
            ["Account No", (r) => <span className="tabular-nums">{show(r.accountNo)}</span>],
            ["IFSC", (r) => show(r.ifsc)],
            ["Branch", (r) => show(r.branch)],
          ]}
          actions={(r) => childActions("bank", r)}
          empty="No bank accounts."
        />
        {readOnly && detail.banks.length > 0 && (
          <p className="mt-2 text-ink-muted" style={{ fontSize: 12 }}>
            Account numbers are shown with only their last four characters here.
          </p>
        )}
      </Section>

      <Section
        title={`All Tally fields (${filledTally} with data, of ${OTHER_HEADINGS.length})`}
        aside={
          <span className="inline-flex items-center gap-3">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Tally fields…" className="h-8 rounded-lg px-2.5 border border-hairline bg-surface-card text-[13px]" style={{ width: 220 }} />
            <Toggle checked={showEmpty} onChange={setShowEmpty} label="Show empty fields" />
          </span>
        }
      >
        {tallyRows.length === 0 ? (
          <p className="text-ink-muted" style={{ fontSize: 13 }}>
            {query ? "No Tally field matches." : "No other Tally fields have data. Switch on “Show empty fields” to fill one in."}
          </p>
        ) : (
          <div className="grid gap-x-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))", fontSize: 13 }}>
            {tallyRows.slice(0, 500).map((r) => (
              <div key={r.heading} className="flex items-center gap-2 py-1" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                <span className="font-mono text-ink-muted shrink-0" style={{ fontSize: 11.5, width: 150 }} title={r.heading}>
                  {r.heading}
                </span>
                <span className="min-w-0 flex-1">
                  {readOnly ? show(r.value) : <InlineText value={r.value || null} field={r.heading} rowLabel={v.name} maxLength={MAX_TALLY_VALUE} onSave={(next) => saveTally(r.heading, next)} />}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {Object.keys(detail.asImported).length > 0 && (
        <Section title="As imported (read-only)">
          <p className="text-ink-muted mb-2" style={{ fontSize: 12 }}>
            The file&apos;s own text where it differs from what the vendor now holds — a value that was not valid, or was matched to a list.
          </p>
          <dl className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", fontSize: 13 }}>
            {Object.entries(detail.asImported).map(([h, t]) => (
              <div key={h} className="flex gap-2">
                <dt className="font-mono text-ink-muted shrink-0" style={{ fontSize: 11.5, width: 150 }}>
                  {h}
                </dt>
                <dd className="text-ink-strong break-words">{t}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {!readOnly && (
        <Section title={`Bank account history (${detail.bankHistory.length})`}>
          {detail.bankHistory.length === 0 ? (
            <p className="text-ink-muted" style={{ fontSize: 13 }}>
              No bank account changes yet.
            </p>
          ) : (
            <table className="w-full border-collapse" style={{ fontSize: 12.5 }}>
              <thead>
                <tr className="text-left text-ink-muted">
                  <th className="py-1 pr-2">When</th>
                  <th className="py-1 pr-2">Who</th>
                  <th className="py-1 pr-2">What</th>
                  <th className="py-1 pr-2">Old value</th>
                  <th className="py-1 pr-2">New value</th>
                </tr>
              </thead>
              <tbody>
                {detail.bankHistory.map((e) => (
                  <tr key={e.id} style={{ borderTop: "1px solid var(--color-hairline)" }}>
                    <td className="py-1 pr-2 whitespace-nowrap">{fmtDateTime(e.changedAt)}</td>
                    <td className="py-1 pr-2">{e.changedByName ?? "—"}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {e.action === "added" ? "Added" : e.action === "removed" ? "Removed" : "Changed"}
                      {e.source !== "edit" ? ` (${e.source === "import" ? "Bulk Import" : "Tally Data Import"})` : ""}
                    </td>
                    <td className="py-1 pr-2">{bankText(e.oldValue)}</td>
                    <td className="py-1 pr-2">{bankText(e.newValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      )}

      <Section title="In the ledgers">
        <p style={{ fontSize: 13 }} className="text-ink-strong">
          {detail.documents.length === 0 ? "No documents name this vendor." : detail.documents.map((d) => `${d.n.toLocaleString("en-IN")} ${d.type.replace(/-/g, " ")}`).join(" · ")}
          {" · "}
          {detail.outstandingLines > 0 ? `${detail.outstandingLines.toLocaleString("en-IN")} payable outstanding lines` : "No outstanding lines"}
        </p>
        <p className="text-ink-muted mt-1" style={{ fontSize: 12 }}>
          {v.usedBy > 0 ? "In use, so it can be deactivated but not deleted." : "Not used by any document or balance, so it can be deleted."}
        </p>
      </Section>

      {editing && (
        <ChildDialog
          vendorId={v.id}
          kind={editing.kind}
          row={editing.row}
          onSaved={(d) => {
            onDetail(d);
            onRow?.(d.row);
            setEditing(null);
          }}
          onConflict={() => void refresh()}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function bankText(v: Record<string, string | boolean | null> | null): React.ReactNode {
  if (!v) return <span className="text-ink-muted">—</span>;
  const parts = [v.accountName, v.bankName, v.accountNo, v.ifsc, v.branch].filter((x) => typeof x === "string" && x.trim());
  return `${parts.join(" · ") || "blank"}${v.isPrimary ? " (primary)" : ""}`;
}

function ChildTable<T extends { id: string }>({ rows, cols, actions, empty }: { rows: T[]; cols: [string, (r: T) => React.ReactNode][]; actions: (r: T) => React.ReactNode; empty: string }) {
  if (rows.length === 0)
    return (
      <p className="text-ink-muted" style={{ fontSize: 13 }}>
        {empty}
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse" style={{ fontSize: 13 }}>
        <thead>
          <tr className="text-left text-ink-muted">
            {cols.map(([h]) => (
              <th key={h} className="py-1 pr-3 font-semibold" style={{ fontSize: 11.5 }}>
                {h}
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} style={{ borderTop: "1px solid var(--color-hairline)" }}>
              {cols.map(([h, render]) => (
                <td key={h} className="py-1.5 pr-3 align-top text-ink-strong">
                  {render(r)}
                </td>
              ))}
              <td className="py-1.5 text-right whitespace-nowrap">{actions(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Add or edit one contact, address or bank account. Saves only the fields that changed. */
function ChildDialog({ vendorId, kind, row, onSaved, onConflict, onClose }: { vendorId: string; kind: VendorChildKind; row: ChildRow | null; onSaved: (d: VendorDetail) => void; onConflict: () => void; onClose: () => void }) {
  const fields = childFieldList(kind);
  const initial: EditValues = Object.fromEntries(fields.map((f) => [f.key, String((row as unknown as Record<string, unknown> | null)?.[f.column] ?? "")]));
  const editFields: EditField[] = fields.map((f) => ({
    key: f.key,
    label: f.label,
    maxLength: f.max,
    span: f.key.startsWith("line") || f.key === "emailCc" ? 4 : 2,
    inputMode: f.format === "pin" ? "numeric" : f.format === "email" || f.format === "emails" ? "email" : f.key === "mobile" || f.key === "phone" || f.key === "fax" ? "tel" : undefined,
  }));
  async function save(values: EditValues) {
    const changes = changedValues(values, initial);
    if (Object.keys(changes).length === 0 && row) {
      onClose();
      return { ok: true as const };
    }
    try {
      const base = Object.fromEntries(Object.keys(changes).map((k) => [k, initial[k] ?? ""]));
      const res = await saveVendorChild({ vendorId, kind, id: row?.id ?? null, changes, base });
      if (!res.ok) {
        if (res.conflict) onConflict();
        return { ok: false as const, error: res.error };
      }
      toast.success(row ? `The ${NOUN[kind]} was saved.` : `The ${NOUN[kind]} was added.`);
      onSaved(res.detail);
      return { ok: true as const };
    } catch {
      return { ok: false as const, error: "Couldn't reach the server. Try again in a moment." };
    }
  }
  return <RecordEditDialog title={row ? `Edit ${NOUN[kind]}` : `Add ${NOUN[kind]}`} fields={editFields} initial={initial} onSave={save} onClose={onClose} />;
}

/** Vendor details in a dialog, loaded when it opens. Admins edit everything here; the Forms view only reads. */
export function VendorDetailsDialog({ vendorId, title, readOnly, onClose, onRow }: { vendorId: string; title: string; readOnly: boolean; onClose: () => void; onRow?: (row: VendorMasterRow) => void }) {
  const [detail, setDetail] = React.useState<VendorDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let live = true;
    (readOnly ? viewVendorDetails(vendorId) : getVendorDetails(vendorId))
      .then((res) => {
        if (!live) return;
        if (res.ok) setDetail(res.detail);
        else setError(res.error);
      })
      .catch(() => live && setError("Couldn't reach the server. Try again in a moment."));
    return () => {
      live = false;
    };
  }, [vendorId, readOnly]);
  return (
    <CenterDialog open title={title} subtitle={detail ? `${detail.row.code ?? "No code"} · created ${fmtDate(detail.row.createdAt)}` : undefined} onClose={onClose} width={1180} accentBar={KYC_ACCENT}>
      {error ? (
        <p className="text-ink-strong" style={{ fontSize: 13.5 }}>
          {error}
        </p>
      ) : !detail ? (
        <p className="text-ink-muted" style={{ fontSize: 13.5 }}>
          Loading…
        </p>
      ) : (
        <VendorDetailsPanel detail={detail} readOnly={readOnly} onDetail={setDetail} onRow={onRow} />
      )}
    </CenterDialog>
  );
}
