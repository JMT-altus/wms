"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { hrContacts } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { rateLimitOrError } from "@/lib/rate-limit";

/* Vendors, HR consultants and Address Book resources share `hrContacts`. */
type Result = { ok: true } | { ok: false; error: string };
const Id = z.string().uuid();
const short = z.string().trim().max(200);

const ContactSchema = z.object({
  id: z.union([Id, z.literal("")]),
  type: z.enum(["resource", "vendor", "consultant"]),
  companyName: short,
  personName: short.min(1, "Add the person's name."),
  service: short.min(1, "Select a service."),
  cellNo: z.string().trim().max(30),
  alternateNo: z.string().trim().max(30),
  email: z.union([z.literal(""), z.string().trim().email("That email address is not valid.").max(200)]),
  notes: z.string().trim().max(2000),
});

async function guard() {
  const me = await requireHrManager();
  return { me, limited: rateLimitOrError(me.id, "write") };
}

function refresh() {
  revalidatePath("/hr/directory");
  revalidatePath("/hr/address-book");
}

export async function saveContact(input: z.input<typeof ContactSchema>): Promise<Result> {
  const { me, limited } = await guard();
  if (limited) return limited;
  const p = ContactSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const { id, ...values } = p.data;
  if (id) await db.update(hrContacts).set({ ...values, updatedAt: new Date() }).where(eq(hrContacts.id, id));
  else await db.insert(hrContacts).values({ ...values, createdById: me.id });
  refresh();
  return { ok: true };
}

export async function setContactArchived(id: string, isArchived: boolean): Promise<Result> {
  const { limited } = await guard();
  if (limited) return limited;
  const p = z.object({ id: Id, isArchived: z.boolean() }).safeParse({ id, isArchived });
  if (!p.success) return { ok: false, error: "Contact not found." };
  await db.update(hrContacts).set({ isArchived: p.data.isArchived, updatedAt: new Date() }).where(eq(hrContacts.id, p.data.id));
  refresh();
  return { ok: true };
}

export async function deleteContact(id: string): Promise<Result> {
  const { limited } = await guard();
  if (limited) return limited;
  const p = Id.safeParse(id);
  if (!p.success) return { ok: false, error: "Contact not found." };
  await db.delete(hrContacts).where(eq(hrContacts.id, p.data));
  refresh();
  return { ok: true };
}
