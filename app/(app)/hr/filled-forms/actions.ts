"use server";

import { z } from "zod";
import { requireHrManager } from "@/lib/hr/access";
import { sendHrEmail } from "@/lib/email/hr";
import { linesToText } from "@/lib/hr/admin/forms";
import { loadForm } from "@/lib/hr/admin/records";
import { rateLimitOrError } from "@/lib/rate-limit";

/** Send a saved form to the person it belongs to. The address comes from their record, never from the caller. */
export async function mailForm(source: "record" | "candidate", id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z.object({ source: z.enum(["record", "candidate"]), id: z.string().uuid() }).safeParse({ source, id });
  if (!p.success) return { ok: false, error: "Form not found." };
  const form = await loadForm(p.data.source, p.data.id);
  if (!form) return { ok: false, error: "Form not found." };
  if (!form.email) return { ok: false, error: "That person has no email address on file." };
  return sendHrEmail({ to: form.email, subject: `${form.title} - ${form.person}`, text: linesToText(form.lines) || "No answers have been saved." });
}
