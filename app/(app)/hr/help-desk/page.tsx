import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DashboardHeader } from "@/components/layout/header";
import { HelpDeskPanel } from "@/components/hr/help-desk-panel";
import { db } from "@/lib/db";
import { employees, hrTickets } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { HR_GROUND } from "@/components/hr/ui";

export const dynamic = "force-dynamic";

export default async function HrHelpDeskPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const startRaising = (await searchParams).new === "1";
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const isManager = await canManageHr(me);

  const assignee = alias(employees, "assignee");
  const rows = await db
    .select({
      id: hrTickets.id,
      number: hrTickets.number,
      subject: hrTickets.subject,
      category: hrTickets.category,
      priority: hrTickets.priority,
      status: hrTickets.status,
      requesterId: hrTickets.requesterId,
      requester: employees.name,
      assigneeId: hrTickets.assigneeId,
      assignee: assignee.name,
      createdAt: hrTickets.createdAt,
    })
    .from(hrTickets)
    .innerJoin(employees, eq(hrTickets.requesterId, employees.id))
    .leftJoin(assignee, eq(hrTickets.assigneeId, assignee.id))
    // Everyone but HR sees their own requests only.
    .where(isManager ? undefined : eq(hrTickets.requesterId, me.id))
    .orderBy(desc(hrTickets.createdAt));

  return (
    <>
      <DashboardHeader generatedAt={new Date()} />
      <div style={{ background: HR_GROUND }} className="min-h-[calc(100dvh-var(--app-header-h))]">
        <main className="mx-auto w-full max-w-[1240px] px-4 pt-5 pb-10 sm:px-6 sm:pt-6 lg:px-8">
          <HelpDeskPanel
            key={startRaising ? "new" : "list"}
            startRaising={startRaising}
            meId={me.id}
            isManager={isManager}
            tickets={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
          />
        </main>
      </div>
    </>
  );
}
