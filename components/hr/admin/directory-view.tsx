"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { Download, Plus, Printer, Search } from "lucide-react";
import { toCsv } from "@/lib/hr/admin/csv";
import { todayYmd } from "@/lib/dates";
import { HR_GRADIENT } from "./gradient";
import { btnPrimary, btnSecondary, card, field, td, th } from "../ui";
import { Chips } from "./chips";
import { ContactModal, ContactTable, useSort, type Column, type Contact } from "./contact-table";

export interface EmployeeRow {
  id: string;
  name: string;
  department: string;
  designation: string;
  phone: string;
  email: string;
}

const CONTACT_COLUMNS: Column<Contact>[] = [
  { key: "personName", label: "Name" },
  { key: "companyName", label: "Company Name" },
  { key: "cellNo", label: "Cell Number" },
  { key: "email", label: "Email" },
];
const EMPLOYEE_COLUMNS: Column<EmployeeRow>[] = [
  { key: "name", label: "Name" },
  { key: "designation", label: "Designation" },
  { key: "department", label: "Department" },
  { key: "phone", label: "Cell Number" },
  { key: "email", label: "Email" },
];

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob(["\ufeff", toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}-${todayYmd()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function DirectoryView({ contacts, staff }: { contacts: Contact[]; staff: EmployeeRow[] }) {
  const [tab, setTab] = React.useState<"vendor" | "consultant" | "employee">("vendor");
  const [query, setQuery] = React.useState("");
  const [archived, setArchived] = React.useState(false);
  const [editing, setEditing] = React.useState<Contact | "new" | null>(null);
  const q = query.trim().toLowerCase();
  const hit = (row: object) => !q || Object.values(row).some((v) => String(v).toLowerCase().includes(q));

  const rows = contacts.filter((c) => c.type === tab && c.isArchived === archived && hit(c));
  const people = staff.filter(hit);
  const { sorted, head } = useSort(people);
  const count = (t: Contact["type"]) => contacts.filter((c) => c.type === t && !c.isArchived).length;
  const title = tab === "vendor" ? "Vendors" : tab === "consultant" ? "HR Consultants" : "Employees";

  const download = () => {
    const columns = tab === "employee" ? EMPLOYEE_COLUMNS : CONTACT_COLUMNS;
    const data: object[] = tab === "employee" ? people : rows;
    downloadCsv(title.toLowerCase().replace(/ /g, "-"), [
      columns.map((c) => c.label),
      ...data.map((r) => columns.map((c) => String((r as Record<string, unknown>)[c.key] ?? ""))),
    ]);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2 p-3 print:hidden`}>
        <Chips
          label="Directory"
          value={tab}
          onChange={setTab}
          options={[
            { value: "vendor", label: `Vendors (${count("vendor")})` },
            { value: "consultant", label: `HR Consultants (${count("consultant")})` },
            { value: "employee", label: `Employees (${staff.length})` },
          ]}
        />
        <span className="relative min-w-0 flex-1 basis-[200px] sm:max-w-[320px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search the directory" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} !mt-0 !py-2 pl-9`} />
        </span>
        <div className="ml-auto flex flex-wrap gap-2 max-sm:ml-0 max-sm:w-full max-sm:[&>*]:flex-1">
          {tab !== "employee" && (
            <button type="button" className={btnSecondary} aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? "Show active" : "Show archived"}</button>
          )}
          <button type="button" className={btnSecondary} onClick={download}><Download size={15} aria-hidden /> Download</button>
          <button type="button" className={btnSecondary} onClick={() => window.print()}><Printer size={15} aria-hidden /> Print / PDF</button>
          {tab !== "employee" && (
            <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} onClick={() => setEditing("new")}><Plus size={15} aria-hidden /> Add</button>
          )}
        </div>
      </div>
      <h2 className="hidden print:block text-[18px] font-bold">JMT Drive Solutions: {title}</h2>

      {tab === "employee" ? (
        <div className={`${card} table-scroll overflow-x-auto print:border-0`}>
          <table className="w-full min-w-[720px] print:min-w-0">
            <thead><tr><th scope="col" className={th}>Sr. No.</th>{EMPLOYEE_COLUMNS.map(head)}<th className={`${th} print:hidden`}>Actions</th></tr></thead>
            <tbody>
              {sorted.map((p, i) => (
                <tr key={p.id} className="transition-colors hover:bg-[#F8FCFF]">
                  <td className={`${td} tabular-nums !text-ink-subtle`}>{i + 1}</td>
                  {EMPLOYEE_COLUMNS.map((c) => (
                    <td key={c.key} className={`${td} ${c.key === "name" ? "font-semibold" : ""}`}>
                      {!p[c.key] ? "-" : c.key === "phone" ? <a href={`tel:${p.phone}`} className="whitespace-nowrap underline-offset-2 hover:underline">{p.phone}</a> : c.key === "email" ? <a href={`mailto:${p.email}`} className="break-all underline-offset-2 hover:underline">{p.email}</a> : p[c.key]}
                    </td>
                  ))}
                  <td className={`${td} print:hidden`}><Link href={`/hr/records/${p.id}` as Route} className="whitespace-nowrap font-semibold text-[#2441BA] underline-offset-2 hover:underline">Open record</Link></td>
                </tr>
              ))}
              {sorted.length === 0 && <tr><td className={`${td} !py-10 text-center !text-ink-muted`} colSpan={7}>No employees match.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <ContactTable key={tab} rows={rows} columns={CONTACT_COLUMNS} onEdit={setEditing} empty={q ? "Nothing matches that search." : archived ? "Nothing archived." : `No ${title.toLowerCase()} added yet.`} />
      )}

      {editing && tab !== "employee" && <ContactModal type={tab} contact={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
