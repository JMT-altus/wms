"use client";

import * as React from "react";
import { Archive, ArchiveRestore, ArrowUpDown, Pencil, Trash2 } from "lucide-react";
import { deleteContact, saveContact, setContactArchived } from "@/app/(app)/hr/directory/actions";
import { confirmToast } from "@/lib/confirm";
import { badge, badgeTone, btnIcon, card, field, label, td, th } from "../ui";
import { FormModal, useAction } from "./modal";

export interface Contact {
  id: string;
  type: "resource" | "vendor" | "consultant";
  companyName: string;
  personName: string;
  service: string;
  cellNo: string;
  alternateNo: string;
  email: string;
  notes: string;
  isArchived: boolean;
}

export const SERVICES = ["IT & Hardware", "Internet & Telecom", "Electrician", "Plumbing", "Housekeeping", "Stationery & Printing", "Courier", "Travel", "Legal & Compliance", "Accounting", "Recruitment", "Training", "Security", "Other"] as const;

export interface Column<T> {
  key: keyof T & string;
  label: string;
}

/** Click a heading to sort by it, again to reverse. */
export function useSort<T>(rows: T[]) {
  const [sort, setSort] = React.useState<{ key: keyof T; dir: 1 | -1 } | null>(null);
  const sorted = sort ? [...rows].sort((a, b) => sort.dir * String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? ""))) : rows;
  const head = (c: Column<T>) => (
    <th key={c.key} scope="col" className={th} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className={`inline-flex items-center gap-1 rounded uppercase tracking-[0.14em] transition-colors hover:text-ink-strong focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 ${sort?.key === c.key ? "text-[#2441BA]" : ""}`} onClick={() => setSort({ key: c.key, dir: sort?.key === c.key && sort.dir === 1 ? -1 : 1 })}>
        {c.label} <ArrowUpDown size={11} aria-hidden />
      </button>
    </th>
  );
  return { sorted, head };
}

export function ContactTable({
  rows,
  columns,
  allowDelete,
  onEdit,
  empty,
}: {
  rows: Contact[];
  columns: Column<Contact>[];
  allowDelete?: boolean;
  onEdit: (c: Contact) => void;
  empty: string;
}) {
  const { busy, run } = useAction();
  const { sorted, head } = useSort(rows);
  return (
    <div className={`${card} table-scroll overflow-x-auto print:border-0`}>
      <table className="w-full min-w-[720px] print:min-w-0">
        <thead>
          <tr>
            <th className={th}>Sr. No.</th>
            {columns.map(head)}
            <th className={`${th} print:hidden`}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((c, i) => (
            <tr key={c.id} className="transition-colors hover:bg-[#F8FCFF]">
              <td className={`${td} tabular-nums !text-ink-subtle`}>{i + 1}</td>
              {columns.map((col) => {
                const v = String(c[col.key] || "");
                return (
                  <td key={col.key} className={`${td} ${col.key === "personName" ? "font-semibold" : ""}`}>
                    {!v ? "-" : col.key === "service" ? <span className={`${badge} ${badgeTone.blue}`}>{v}</span>
                      : col.key === "cellNo" || col.key === "alternateNo" ? <a href={`tel:${v}`} className="whitespace-nowrap underline-offset-2 hover:underline">{v}</a>
                      : col.key === "email" ? <a href={`mailto:${v}`} className="break-all underline-offset-2 hover:underline">{v}</a>
                      : v}
                  </td>
                );
              })}
              <td className={`${td} print:hidden`}>
                <span className="flex gap-1">
                  <button type="button" className={btnIcon} aria-label={`Edit ${c.personName}`} onClick={() => onEdit(c)}><Pencil size={14} /></button>
                  <button type="button" className={btnIcon} disabled={busy} aria-label={`${c.isArchived ? "Restore" : "Archive"} ${c.personName}`} onClick={() => void run(() => setContactArchived(c.id, !c.isArchived), c.isArchived ? "Restored." : "Archived.")}>
                    {c.isArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                  </button>
                  {allowDelete && (
                    <button type="button" className={`${btnIcon} hover:!border-[#BDD0F3] hover:!bg-[#E1EEFB] hover:!text-[#2A53B2]`} disabled={busy} aria-label={`Delete ${c.personName}`} onClick={async () => {
                      if (await confirmToast({ message: `Delete ${c.personName}?`, confirmLabel: "Delete", danger: true })) await run(() => deleteContact(c.id), "Deleted.");
                    }}><Trash2 size={14} /></button>
                  )}
                </span>
              </td>
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr><td className={`${td} !py-10 text-center !text-ink-muted`} colSpan={columns.length + 2}>{empty}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function ContactModal({ contact, type, onClose }: { contact: Contact | null; type: Contact["type"]; onClose: () => void }) {
  const { busy, run } = useAction();
  return (
    <FormModal
      open
      title={contact ? "Edit contact" : "Add contact"}
      busy={busy}
      onClose={onClose}
      onSubmit={async (d) => {
        const v = (k: string) => String(d.get(k) ?? "");
        const ok = await run(
          () => saveContact({ id: contact?.id ?? "", type, companyName: v("companyName"), personName: v("personName"), service: v("service"), cellNo: v("cellNo"), alternateNo: v("alternateNo"), email: v("email"), notes: v("notes") }),
          "Saved.",
        );
        if (ok) onClose();
      }}
    >
      <label className={label}>Company name<input name="companyName" className={field} maxLength={200} defaultValue={contact?.companyName} /></label>
      <label className={label}>Person name *<input name="personName" required className={field} maxLength={200} defaultValue={contact?.personName} /></label>
      <label className={label}>
        Service *
        <select name="service" required className={field} defaultValue={contact?.service ?? ""}>
          <option value="">Select a service</option>
          {contact && !(SERVICES as readonly string[]).includes(contact.service) && <option>{contact.service}</option>}
          {SERVICES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </label>
      <label className={label}>Cell no<input name="cellNo" type="tel" className={field} maxLength={30} defaultValue={contact?.cellNo} /></label>
      <label className={label}>Alternate no<input name="alternateNo" type="tel" className={field} maxLength={30} defaultValue={contact?.alternateNo} /></label>
      <label className={label}>Email<input name="email" type="email" className={field} maxLength={200} defaultValue={contact?.email} /></label>
      <label className={`${label} sm:col-span-2`}>Service description / notes<textarea name="notes" rows={3} className={field} maxLength={2000} defaultValue={contact?.notes} /></label>
    </FormModal>
  );
}
