import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { TicketDetail } from "@/components/hr/admin/ticket-detail";
import { db } from "@/lib/db";
import { employees, hrTickets, hrTicketMessages } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { listHrFiles, signedHrFileUrl } from "@/lib/hr/files";
import { listAssignees } from "@/lib/hr/admin/assignees";
import { btnSecondary } from "@/components/hr/ui";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [ticket] = await db.select().from(hrTickets).where(eq(hrTickets.id, id)).limit(1);
  const isManager = await canManageHr(me);
  if (!ticket || (!isManager && ticket.requesterId !== me.id)) notFound();

  const [[requester], messages, files, assignees] = await Promise.all([
    db.select({ name: employees.name }).from(employees).where(eq(employees.id, ticket.requesterId)).limit(1),
    db
      .select({ id: hrTicketMessages.id, body: hrTicketMessages.body, createdAt: hrTicketMessages.createdAt, author: employees.name })
      .from(hrTicketMessages)
      .leftJoin(employees, eq(hrTicketMessages.authorId, employees.id))
      .where(eq(hrTicketMessages.ticketId, ticket.id))
      .orderBy(asc(hrTicketMessages.createdAt)),
    listHrFiles("ticket", ticket.id),
    isManager ? listAssignees() : Promise.resolve([]),
  ]);

  // Someone deactivated, or no longer allowed to take tickets, is still this ticket's owner: keep them in the list
  // so the select shows who has it instead of "Unassigned".
  if (isManager && ticket.assigneeId && !assignees.some((a) => a.id === ticket.assigneeId)) {
    const [current] = await db.select({ name: employees.name }).from(employees).where(eq(employees.id, ticket.assigneeId)).limit(1);
    assignees.push({ id: ticket.assigneeId, name: `${current?.name ?? "Former employee"} (no longer assignable)` });
  }

  return (
    <HrPage
      eyebrow="HR · Help Desk"
      title={`#${ticket.number} ${ticket.subject}`}
      actions={<Link href="/hr/help-desk" className={btnSecondary}>Back to tickets</Link>}
    >
      <TicketDetail
        isManager={isManager}
        assignees={assignees}
        ticket={{
          id: ticket.id,
          category: ticket.category,
          priority: ticket.priority,
          status: ticket.status,
          details: ticket.details,
          assigneeId: ticket.assigneeId,
          requester: requester?.name ?? "-",
          createdAt: ticket.createdAt.toISOString(),
        }}
        messages={messages.map((m) => ({ id: m.id, body: m.body, author: m.author ?? "Former employee", createdAt: m.createdAt.toISOString() }))}
        files={await Promise.all(files.map(async (f) => ({ id: f.id, name: f.fileName, url: await signedHrFileUrl(f.storagePath) })))}
      />
    </HrPage>
  );
}
