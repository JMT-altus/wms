"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ArrowRight, Search, UserRoundSearch } from "lucide-react";
import { EmployeeAvatar } from "./person-avatar";
import { badge, badgeTone, card, cardHover, field } from "../ui";
import { Chips } from "./chips";

interface GridPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
  designation: string;
  department: string;
  isActive: boolean;
  missing: boolean;
}

export function PeopleGrid({ people }: { people: GridPerson[] }) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<"current" | "all">("current");
  const q = query.trim().toLowerCase();
  const shown = people.filter((p) => (status === "all" || p.isActive) && (!q || `${p.name} ${p.designation} ${p.department}`.toLowerCase().includes(q)));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-3 p-3 sm:p-3.5`}>
        <span className="relative min-w-0 flex-1 basis-[220px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search people" placeholder="Search by name, designation or department" value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} !mt-0 !py-2 pl-9`} />
        </span>
        <select aria-label="Jump to a person" className={`${field} !mt-0 !w-auto !py-2 max-w-full max-sm:!w-full`} value="" onChange={(e) => e.target.value && router.push(`/hr/records/${e.target.value}` as Route)}>
          <option value="">Jump to a person...</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="min-w-0 max-sm:w-full">
          <Chips label="Status" value={status} onChange={setStatus} options={[{ value: "current", label: `Current (${people.filter((p) => p.isActive).length})` }, { value: "all", label: `All people (${people.length})` }]} />
        </div>
      </div>
      <p aria-live="polite" className="text-[12.5px] text-ink-subtle">
        Showing {shown.length} of {people.length} {people.length === 1 ? "person" : "people"}
      </p>
      {shown.length === 0 ? (
        <div className={`${card} px-5 py-12 text-center`}>
          <UserRoundSearch size={32} strokeWidth={1.6} aria-hidden className="mx-auto text-ink-subtle" />
          <p className="mt-3 text-[15px] font-bold text-ink-strong">Nobody matches</p>
          <p className="mt-1 text-[13.5px] text-ink-muted">{q ? "Try a different name, designation or department." : "No current people. Switch to All people to see former employees."}</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((p) => (
            <li key={p.id}>
              <Link href={`/hr/records/${p.id}` as Route} className={`${card} ${cardHover} group flex h-full flex-col gap-3 p-4`}>
                <span className="flex items-center gap-3">
                  <EmployeeAvatar name={p.name} url={p.avatarUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold text-ink-strong">{p.name}</span>
                    <span className="block truncate text-[12.5px] text-ink-subtle">{[p.designation, p.department].filter(Boolean).join(" · ") || "No designation"}</span>
                  </span>
                </span>
                <span className="mt-auto flex flex-wrap items-center gap-2">
                  <span className={`${badge} ${p.isActive ? badgeTone.green : badgeTone.grey}`}>{p.isActive ? "Active" : "Former"}</span>
                  {p.missing && <span className={`${badge} ${badgeTone.amber}`}>Details missing</span>}
                  <span className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#2441BA]">
                    Open <ArrowRight size={14} aria-hidden className="transition-transform group-hover:translate-x-0.5" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
