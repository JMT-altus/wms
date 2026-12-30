"use client";

import * as React from "react";
import { Download, Search } from "lucide-react";
import { badge, badgeTone, btnSecondary, card, field, td, th } from "../ui";
import { Chips } from "./chips";

interface BackupPerson {
  id: string;
  name: string;
  email: string;
  department: string;
  isActive: boolean;
  records: number;
}

export function BackupTable({ people }: { people: BackupPerson[] }) {
  const [query, setQuery] = React.useState("");
  const [tab, setTab] = React.useState<"all" | "current" | "former">("all");
  const q = query.trim().toLowerCase();
  const current = people.filter((p) => p.isActive).length;
  const shown = people.filter((p) => (tab === "all" || p.isActive === (tab === "current")) && (!q || `${p.name} ${p.email} ${p.department}`.toLowerCase().includes(q)));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2 p-3`}>
        <span className="relative min-w-0 flex-1 basis-[220px] sm:max-w-[340px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search by name, email or department" placeholder="Search by name, email or department" value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} !mt-0 !py-2 pl-9`} />
        </span>
        <Chips label="Employment" value={tab} onChange={setTab} options={[{ value: "all", label: `All (${people.length})` }, { value: "current", label: `Current (${current})` }, { value: "former", label: `Former (${people.length - current})` }]} />
      </div>
      <div className={`${card} table-scroll overflow-x-auto`}>
        <table className="w-full min-w-[620px]">
          <thead><tr>{["Person", "Department", "Status", "Records"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="transition-colors hover:bg-[#F8FCFF]">
                <td className={td}><span className="block font-semibold">{p.name}</span><span className="block break-all text-[12.5px] text-ink-subtle">{p.email}</span></td>
                <td className={td}>{p.department || "-"}</td>
                <td className={td}><span className={`${badge} ${p.isActive ? badgeTone.green : badgeTone.grey}`}>{p.isActive ? "Current" : "Former"}</span></td>
                <td className={td}>
                  <span className="flex items-center gap-3 flex-wrap">
                    <a href={`/hr/backup/${p.id}`} className={`${btnSecondary} !h-8 !text-[12.5px]`}><Download size={14} aria-hidden /> Download ZIP</a>
                    <span className="text-[12px] text-ink-subtle">{p.records} saved</span>
                  </span>
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td className={`${td} !py-10 text-center !text-ink-muted`} colSpan={4}>Nobody matches.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
