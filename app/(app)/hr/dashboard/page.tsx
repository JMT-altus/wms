import Link from "next/link";
import type { Route } from "next";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { ArrowUpRight, BookUser, CalendarDays, ChevronRight, ClipboardList, DatabaseBackup, FileText, Handshake, Laptop, LifeBuoy, ScrollText, Target, UserSearch, Users, type LucideIcon } from "lucide-react";
import { card, cardHover, hrTone, type HrTone } from "@/components/hr/ui";
import { db } from "@/lib/db";
import { hrAssets, hrCandidates, hrContacts, hrPolicies, hrRecords, hrTickets } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { listPeople } from "@/lib/hr/admin/records";
import { listHolidays } from "@/lib/queries/holidays";
import { fmtDate, todayYmd } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const [people, candidates, tickets, records, assets, contacts, policies, holidays] = await Promise.all([
    listPeople(),
    db.select({ stage: hrCandidates.stage }).from(hrCandidates).where(isNull(hrCandidates.deletedAt)),
    db.select({ assigneeId: hrTickets.assigneeId }).from(hrTickets).where(ne(hrTickets.status, "resolved")),
    db.select({ kind: hrRecords.kind, employeeId: hrRecords.employeeId, status: hrRecords.status }).from(hrRecords).where(and(ne(hrRecords.kind, "person_file"), sql`${hrRecords.kind} not like 'template:%'`)),
    db.select({ issuedToId: hrAssets.issuedToId }).from(hrAssets),
    db.select({ type: hrContacts.type }).from(hrContacts).where(eq(hrContacts.isArchived, false)),
    db.select({ id: hrPolicies.id }).from(hrPolicies).where(and(eq(hrPolicies.category, "firm"), eq(hrPolicies.status, "published"))),
    listHolidays(),
  ]);
  const active = people.filter((p) => p.isActive);
  const onboarded = new Set(records.filter((r) => r.kind === "onboarding" && r.status === "submitted").map((r) => r.employeeId));
  const next = holidays.find((h) => h.isActive && h.holidayDate >= todayYmd());

  const pendingOnboarding = active.filter((p) => !onboarded.has(p.id)).length;
  const unassigned = tickets.filter((t) => !t.assigneeId).length;

  const tiles: { label: string; value: number; note: string; href: string; tone: HrTone; icon: LucideIcon }[] = [
    { label: "Active employees", value: active.length, note: `${people.length - active.length} former`, href: "/hr/records", tone: "magenta", icon: Users },
    { label: "Onboarding pending", value: pendingOnboarding, note: pendingOnboarding === 0 ? "everyone has submitted" : "no submitted onboarding form", href: "/hr/records", tone: "amber", icon: ClipboardList },
    { label: "Open tickets", value: tickets.length, note: `${unassigned} unassigned`, href: "/hr/help-desk", tone: "coral", icon: LifeBuoy },
    { label: "Candidates", value: candidates.length, note: `${candidates.filter((c) => c.stage === "shortlisted").length} shortlisted`, href: "/hr/post-appointment/candidate-records", tone: "teal", icon: UserSearch },
    { label: "Saved forms", value: records.length, note: `${records.filter((r) => r.status === "draft").length} drafts`, href: "/hr/filled-forms", tone: "blue", icon: FileText },
    { label: "Firm policies", value: policies.length, note: "published", href: "/hr/policies", tone: "violet", icon: ScrollText },
    { label: "Assets", value: assets.length, note: `${assets.filter((a) => a.issuedToId).length} issued`, href: "/hr/assets", tone: "green", icon: Laptop },
    { label: "Vendors & consultants", value: contacts.filter((c) => c.type !== "resource").length, note: `${contacts.filter((c) => c.type === "resource").length} address book resources`, href: "/hr/directory", tone: "rose", icon: Handshake },
  ];
  const links: { title: string; note: string; href: string; tone: HrTone; icon: LucideIcon }[] = [
    { title: "Holiday List", note: next ? `Next: ${next.label}, ${fmtDate(next.holidayDate)}` : "No upcoming holiday", href: "/hr/holidays", tone: "amber", icon: CalendarDays },
    { title: "Address Book", note: "Service resources and employee contacts", href: "/hr/address-book", tone: "teal", icon: BookUser },
    { title: "KPI Management", note: "Assign and track KPIs", href: "/hr/kpi", tone: "violet", icon: Target },
    { title: "Records Backup", note: "Download a person's records", href: "/hr/backup", tone: "blue", icon: DatabaseBackup },
  ];

  return (
    <HrPage title="HR Dashboard" subtitle="Where things stand, and where to go next.">
      <section aria-labelledby="hr-glance" className="grid gap-3">
        <h2 id="hr-glance" className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-subtle">At a glance</h2>
        <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {tiles.map((t, i) => {
            const c = hrTone[t.tone];
            return (
              <li key={t.label} className="motion-safe:animate-[fadeUp_420ms_ease-out_both]" style={{ animationDelay: `${i * 45}ms` }}>
                <Link href={t.href as Route} className={`${card} ${cardHover} group relative flex h-full flex-col overflow-hidden p-4 sm:p-5`}>
                  <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: c.solid }} />
                  <span className="flex items-start justify-between gap-2">
                    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: c.bg, color: c.fg }}>
                      <t.icon size={19} />
                    </span>
                    <ArrowUpRight size={16} aria-hidden className="mt-1 text-[#A6B0BB] transition-[transform,color] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink-strong" />
                  </span>
                  <span className="mt-3 block text-[30px] font-bold leading-none tabular-nums text-ink-strong sm:text-[34px]">{t.value.toLocaleString("en-IN")}</span>
                  <span className="mt-2 block text-[13.5px] font-semibold text-ink-strong">{t.label}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-snug" style={{ color: c.fg }}>{t.note}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="hr-quick" className="grid gap-3">
        <h2 id="hr-quick" className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-subtle">Quick links</h2>
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          {links.map((l) => {
            const c = hrTone[l.tone];
            return (
              <li key={l.href}>
                <Link href={l.href as Route} className={`${card} ${cardHover} group flex h-full items-center gap-3 p-4`}>
                  <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: c.bg, color: c.fg }}>
                    <l.icon size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-bold text-ink-strong">{l.title}</span>
                    <span className="block text-[12.5px] leading-snug text-ink-muted">{l.note}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-[#A6B0BB] transition-transform group-hover:translate-x-0.5 group-hover:text-ink-strong" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </HrPage>
  );
}
