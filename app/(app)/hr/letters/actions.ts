"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrCandidates, hrRecords } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { sendHrEmail } from "@/lib/email/hr";
import { rateLimitOrError } from "@/lib/rate-limit";
import { designProblem, LetterDesignSchema } from "@/lib/hr/letters/design";
import { templateKind } from "@/lib/hr/letters/design-store";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";

const Input = z.object({
  templateKey: z.string().regex(/^[a-z0-9-]{1,60}$/),
  title: z.string().min(1).max(200),
  recipientKind: z.enum(["candidate", "employee"]),
  recipientId: z.string().uuid(),
  /** The letter as it reads on screen. */
  text: z.string().min(1).max(60_000),
  values: z.record(z.string().max(60), z.string().max(5_000)),
});
type Result = { ok: true } | { ok: false; error: string };

async function record(meId: string, d: z.infer<typeof Input>, emailedTo?: string) {
  await db.insert(hrRecords).values({
    kind: `letter:${d.templateKey}`,
    title: d.title,
    employeeId: d.recipientKind === "employee" ? d.recipientId : null,
    candidateId: d.recipientKind === "candidate" ? d.recipientId : null,
    status: "submitted",
    submittedAt: new Date(),
    createdById: meId,
    data: { values: d.values, text: d.text, ...(emailedTo ? { emailedTo } : {}) },
  });
  revalidatePath("/hr/filled-forms");
}

export async function saveLetter(input: z.input<typeof Input>): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: "Pick a recipient and check the letter." };
  await record(me.id, p.data);
  return { ok: true };
}

/** The address is looked up from the chosen person; a caller cannot name one. */
export async function emailLetter(input: z.input<typeof Input>): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: "Pick a recipient and check the letter." };
  const d = p.data;
  const table = d.recipientKind === "employee" ? employees : hrCandidates;
  const [row] = await db.select({ email: table.email }).from(table).where(eq(table.id, d.recipientId)).limit(1);
  if (!row?.email) return { ok: false, error: "That person has no email address on file." };
  const sent = await sendHrEmail({ to: row.email, subject: d.title, text: d.text });
  if (!sent.ok) return sent;
  await record(me.id, d, row.email);
  return { ok: true };
}

/** Saves a new version of a letter's template. Letters already saved or sent keep their text. */
export async function saveLetterTemplate(input: { key: string; design: unknown }): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const template = Object.hasOwn(LETTER_TEMPLATES, input.key) ? LETTER_TEMPLATES[input.key] : undefined;
  const p = LetterDesignSchema.safeParse(input.design);
  if (!template || !p.success) return { ok: false, error: p.error?.issues[0]?.message ?? "That template couldn't be read." };
  const problem = designProblem(p.data);
  if (problem) return { ok: false, error: problem };
  await db.insert(hrRecords).values({
    kind: templateKind(template.key),
    title: `${template.title} template`,
    status: "submitted",
    submittedAt: new Date(),
    createdById: me.id,
    data: { design: p.data },
  });
  revalidatePath("/hr", "layout");
  return { ok: true };
}
