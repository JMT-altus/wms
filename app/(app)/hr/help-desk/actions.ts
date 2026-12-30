"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrFiles, hrTickets, hrTicketMessages } from "@/db/schema";
import { canManageHr, requireHrManager, requireHrUser } from "@/lib/hr/access";
import { saveHrFile } from "@/lib/hr/files";
import { canBeAssigned } from "@/lib/hr/admin/assignees";
import { MAX_TICKET_FILES, TICKET_CATEGORIES, TICKET_PRIORITIES, statusAfterReply } from "@/lib/hr/admin/tickets";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };
const PATH = "/hr/help-desk";
const Id = z.string().uuid();

/** The ticket, only for its requester or an HR manager. */
async function reachable(ticketId: unknown) {
  const me = await requireHrUser();
  const id = Id.safeParse(ticketId);
  if (!id.success) return { me, ticket: null, manager: false };
  const [ticket] = await db.select().from(hrTickets).where(eq(hrTickets.id, id.data)).limit(1);
  const manager = await canManageHr(me);
  return { me, ticket: ticket && (manager || ticket.requesterId === me.id) ? ticket : null, manager };
}

const RaiseSchema = z.object({
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string().trim().min(1, "Add a subject.").max(200),
  details: z.string().trim().min(1, "Describe your request.").max(5000),
  priority: z.enum(TICKET_PRIORITIES),
});

export async function raiseTicket(input: z.input<typeof RaiseSchema>): Promise<Result<{ id: string }>> {
  const me = await requireHrUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = RaiseSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const [row] = await db.insert(hrTickets).values({ ...p.data, requesterId: me.id }).returning({ id: hrTickets.id });
  revalidatePath(PATH);
  return { ok: true, id: row!.id };
}

/** One attachment per call, so a request never carries more than one file. */
export async function attachTicketFile(form: FormData): Promise<Result> {
  const { me, ticket } = await reachable(form.get("ticketId"));
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  if (!ticket) return { ok: false, error: "Ticket not found." };
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Pick a file." };
  const existing = await db.select({ id: hrFiles.id }).from(hrFiles).where(and(eq(hrFiles.ownerKind, "ticket"), eq(hrFiles.ownerId, ticket.id)));
  if (existing.length >= MAX_TICKET_FILES) return { ok: false, error: `A ticket holds up to ${MAX_TICKET_FILES} files.` };
  const saved = await saveHrFile({ ownerKind: "ticket", ownerId: ticket.id, field: "attachment", file, uploadedById: me.id });
  if (!saved.ok) return saved;
  revalidatePath(`${PATH}/${ticket.id}`);
  return { ok: true };
}

export async function replyToTicket(ticketId: string, body: string): Promise<Result> {
  const { me, ticket } = await reachable(ticketId);
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  if (!ticket) return { ok: false, error: "Ticket not found." };
  const p = z.string().trim().min(1).max(5000).safeParse(body);
  if (!p.success) return { ok: false, error: "Write a reply of up to 5,000 characters." };
  const status = statusAfterReply(ticket.status, ticket.requesterId === me.id);
  await db.transaction(async (tx) => {
    await tx.insert(hrTicketMessages).values({ ticketId: ticket.id, authorId: me.id, body: p.data });
    await tx
      .update(hrTickets)
      .set({ status, updatedAt: new Date(), ...(status !== "resolved" ? { resolvedAt: null } : {}) })
      .where(eq(hrTickets.id, ticket.id));
  });
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${ticket.id}`);
  return { ok: true };
}

export async function setTicketStatus(ticketId: string, status: "with_hr" | "waiting_employee" | "resolved"): Promise<Result> {
  const { me, ticket, manager } = await reachable(ticketId);
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  if (!ticket) return { ok: false, error: "Ticket not found." };
  const p = z.enum(["with_hr", "waiting_employee", "resolved"]).safeParse(status);
  if (!p.success) return { ok: false, error: "Unknown status." };
  // The requester may close or reopen their own ticket; only HR may put it on hold for them.
  if (!manager && p.data === "waiting_employee") return { ok: false, error: "Only HR can set that status." };
  await db
    .update(hrTickets)
    .set({ status: p.data, updatedAt: new Date(), resolvedAt: p.data === "resolved" ? new Date() : null })
    .where(eq(hrTickets.id, ticket.id));
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${ticket.id}`);
  return { ok: true };
}

export async function assignTicket(ticketId: string, assigneeId: string): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const id = Id.safeParse(ticketId);
  const to = z.union([Id, z.literal("")]).safeParse(assigneeId);
  if (!id.success || !to.success) return { ok: false, error: "Pick a ticket and a person." };
  if (to.data) {
    const [person] = await db.select().from(employees).where(eq(employees.id, to.data)).limit(1);
    if (!person || !(await canBeAssigned(person))) return { ok: false, error: "That person does not handle HR tickets." };
  }
  await db.update(hrTickets).set({ assigneeId: to.data || null, updatedAt: new Date() }).where(eq(hrTickets.id, id.data));
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${id.data}`);
  return { ok: true };
}
