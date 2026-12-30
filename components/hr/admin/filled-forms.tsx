"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { Download, Eye, Mail, Search } from "lucide-react";
import type { FormRow } from "@/lib/hr/admin/records";
import { fmtDate } from "@/lib/dates";
import { badge, badgeTone, card, field, td, th } from "../ui";
import { MailButton } from "./mail-button";

export function FilledForms({ rows }: { rows: FormRow[] }) {
  const [query, setQuery] = React.useState("");
  const [section, setSection] = React.useState("");
  const [form, setForm] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [sort, setSort] = React.useState<"newest" | "oldest" | "name">("newest");
  const q = query.trim().toLowerCase();
  const shown = rows
    .filter((r) => (!section || r.section === section) && (!form || r.form === form) && (!status || r.status === status) && (!q || `${r.person} ${r.form}`.toLowerCase().includes(q)))
    .sort((a, b) => (sort === "name" ? a.person.localeCompare(b.person) : sort === "oldest" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  const unique = (k: "section" | "form") => [...new Set(rows.map((r) => r[k]))].sort();
  const select = `${field} !mt-0 !py-2 !w-auto max-w-full max-sm:min-w-0 max-sm:flex-1 max-sm:basis-[140px]`;
  const href = (r: FormRow) => `/hr/filled-forms/${r.id}${r.source === "candidate" ? "?source=candidate" : ""}`;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-2 p-3`}>
        <span className="relative min-w-0 flex-1 basis-[220px] sm:max-w-[340px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search employee or form" placeholder="Search employee or form..." value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} !mt-0 !py-2 pl-9`} />
        </span>
        <select aria-label="Section" className={select} value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All sections</option>
          {unique("section").map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Form" className={`${select} sm:max-w-[240px]`} value={form} onChange={(e) => setForm(e.target.value)}>
          <option value="">All forms</option>
          {unique("form").map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Status" className={select} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="submitted">Submitted</option>
          <option value="draft">Draft</option>
        </select>
        <select aria-label="Sort" className={select} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="newest">Sort: Newest</option>
          <option value="oldest">Sort: Oldest</option>
          <option value="name">Sort: Name</option>
        </select>
      </div>
      <p aria-live="polite" className="text-[12.5px] text-ink-subtle">Showing {shown.length} of {rows.length} {rows.length === 1 ? "form" : "forms"}</p>
      <div className={`${card} table-scroll overflow-x-auto`}>
        <table className="w-full min-w-[760px]">
          <thead><tr>{["Employee", "Form", "HR Section", "Submitted On", "Status", "Actions"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.source}-${r.id}`} className="transition-colors hover:bg-[#F8FCFF]">
                <td className={`${td} font-semibold`}>{r.person}</td>
                <td className={td}>{r.form}</td>
                <td className={td}><span className={`${badge} ${badgeTone.blue}`}>{r.section}</span></td>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(new Date(r.date))}</td>
                <td className={td}><span className={`${badge} ${r.status === "submitted" ? badgeTone.green : badgeTone.amber}`}>{r.status === "submitted" ? "Submitted" : "Draft"}</span></td>
                <td className={td}>
                  <span className="flex gap-3 whitespace-nowrap">
                    <Link href={href(r) as Route} className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#2441BA] underline-offset-2 hover:underline"><Eye size={13} aria-hidden /> View</Link>
                    <a href={`/hr/filled-forms/${r.id}/download?source=${r.source}`} className="inline-flex items-center gap-1 text-[13px] font-semibold underline-offset-2 hover:underline"><Download size={13} aria-hidden /> Download</a>
                    <MailButton source={r.source} id={r.id} person={r.person} className="inline-flex items-center gap-1 text-[13px] font-semibold underline-offset-2 hover:underline disabled:opacity-50"><Mail size={13} aria-hidden /> Mail</MailButton>
                  </span>
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td className={`${td} !py-10 text-center !text-ink-muted`} colSpan={6}>{rows.length ? "No forms match these filters." : "Nothing has been filled in yet."}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
