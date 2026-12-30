"use client";

import * as React from "react";
import { MessageCircle, Plus, Search } from "lucide-react";
import { HR_GRADIENT } from "./gradient";
import { btnPrimary, btnSecondary, card, field, td, th } from "../ui";
import { Chips } from "./chips";
import { ContactModal, ContactTable, SERVICES, type Column, type Contact } from "./contact-table";
import type { EmployeeRow } from "./directory-view";

const COLUMNS: Column<Contact>[] = [
  { key: "companyName", label: "Company Name" },
  { key: "personName", label: "Person Name" },
  { key: "service", label: "Service" },
  { key: "cellNo", label: "Cell No" },
  { key: "alternateNo", label: "Alternate No" },
  { key: "email", label: "Email" },
];

/** A wa.me link, or null when the number is not usable. Ten digits are read as an Indian mobile. */
function whatsapp(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `https://wa.me/91${d}` : d.length > 10 ? `https://wa.me/${d}` : null;
}

export function AddressBook({ contacts, staff }: { contacts: Contact[]; staff: EmployeeRow[] }) {
  const [tab, setTab] = React.useState<"active" | "inactive">("active");
  const [query, setQuery] = React.useState("");
  const [service, setService] = React.useState("");
  const [editing, setEditing] = React.useState<Contact | "new" | null>(null);
  const q = query.trim().toLowerCase();
  const inactive = tab === "inactive";
  const rows = contacts.filter(
    (c) => c.isArchived === inactive && (!service || c.service === service) && (!q || [c.personName, c.companyName, c.cellNo, c.alternateNo, c.email].some((v) => v.toLowerCase().includes(q))),
  );
  const people = staff.filter((p) => !q || [p.name, p.designation, p.phone, p.email].some((v) => v.toLowerCase().includes(q)));
  const services = [...new Set([...SERVICES, ...contacts.map((c) => c.service)])];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2 p-3`}>
        <Chips
          label="Status"
          value={tab}
          onChange={setTab}
          options={[
            { value: "active", label: `Active (${contacts.filter((c) => !c.isArchived).length})` },
            { value: "inactive", label: `Inactive (${contacts.filter((c) => c.isArchived).length})` },
          ]}
        />
        <span className="relative min-w-0 flex-1 basis-[200px] sm:max-w-[320px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search name, company, number" placeholder="Search name, company, number..." value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} !mt-0 !py-2 pl-9`} />
        </span>
        <select aria-label="Service" className={`${field} !mt-0 !py-2 !w-auto max-w-full max-sm:!w-full`} value={service} onChange={(e) => setService(e.target.value)}>
          <option value="">All services</option>
          {services.map((s) => <option key={s}>{s}</option>)}
        </select>
        <button type="button" className={`${btnPrimary} ml-auto max-sm:ml-0 max-sm:w-full`} style={{ background: HR_GRADIENT }} onClick={() => setEditing("new")}><Plus size={15} aria-hidden /> Add contact</button>
      </div>

      <h2 className="text-[16px] font-bold text-ink-strong">Resources ({rows.length})</h2>
      <ContactTable rows={rows} columns={COLUMNS} allowDelete onEdit={setEditing} empty={q || service ? "Nothing matches these filters." : inactive ? "No inactive contacts." : "No contacts added yet."} />

      <div>
        <h2 className="text-[16px] font-bold text-ink-strong">Employees ({people.length})</h2>
        <p className="text-[13px] text-ink-muted">Phone numbers come from their onboarding form, or their account.</p>
      </div>
      <div className={`${card} table-scroll max-h-[480px] overflow-auto`}>
        <table className="w-full min-w-[640px]">
          <thead className="sticky top-0 z-[1]">
            <tr><th className={th}>Sr. No.</th><th className={th}>Name</th><th className={th}>Designation</th><th className={th}>Cell No</th><th className={th}>Email</th><th className={th}><span className="sr-only">WhatsApp</span></th></tr>
          </thead>
          <tbody>
            {people.map((p, i) => {
              const link = whatsapp(p.phone);
              return (
                <tr key={p.id} className="transition-colors hover:bg-[#F8FCFF]">
                  <td className={`${td} tabular-nums !text-ink-subtle`}>{i + 1}</td>
                  <td className={`${td} font-semibold`}>{p.name}</td>
                  <td className={td}>{p.designation || "-"}</td>
                  <td className={td}>{p.phone ? <a href={`tel:${p.phone}`} className="whitespace-nowrap underline-offset-2 hover:underline">{p.phone}</a> : "-"}</td>
                  <td className={td}>{p.email ? <a href={`mailto:${p.email}`} className="break-all underline-offset-2 hover:underline">{p.email}</a> : "-"}</td>
                  <td className={td}>
                    {link && (
                      <a href={link} target="_blank" rel="noopener noreferrer" className={`${btnSecondary} !h-8 !border-[#B8E0F3] !text-[12.5px] !text-[#00617E] hover:!bg-[#E9F3FF]`}><MessageCircle size={14} aria-hidden /> WhatsApp</a>
                    )}
                  </td>
                </tr>
              );
            })}
            {people.length === 0 && <tr><td className={`${td} !py-10 text-center !text-ink-muted`} colSpan={6}>No employees match.</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && <ContactModal type="resource" contact={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
