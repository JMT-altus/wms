import { z } from "zod";
import { isRealIsoDate } from "@/lib/leave/workflow";
import { parseAmount, AMOUNT_PATTERN } from "@/lib/collections/money";

/**
 * A follow-up as submitted. The author is never part of the input — the server
 * takes it from the session — and neither is any financial figure.
 */
export const FollowUpInput = z
  .object({
    partyName: z.string().trim().min(1, "Choose a party.").max(200),
    nextFollowupDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.")
      .refine(isRealIsoDate, "Use a valid date.")
      .nullish(),
    note: z.string().trim().max(2000, "Notes are limited to 2,000 characters.").nullish(),
  })
  .strict()
  .refine((v) => Boolean(v.nextFollowupDate) || Boolean(v.note && v.note.length > 0), {
    message: "Enter a next follow-up date or a note.",
    path: ["note"],
  });

export type FollowUpInputT = z.infer<typeof FollowUpInput>;

/**
 * An edit of one comment (a follow-up's note). `expectedNote` is the text the
 * editor started from: if the stored note has changed since, the edit is
 * refused instead of overwriting someone else's change. The editor is never
 * part of the input — the server takes it from the session.
 */
export const EditCommentInput = z
  .object({
    id: z.string().uuid("That comment could not be found."),
    expectedNote: z.string().max(2000),
    note: z.string().trim().min(1, "A comment can't be empty.").max(2000, "Notes are limited to 2,000 characters."),
  })
  .strict();

/**
 * A deletion of one comment. `partyName` is the company the comment is shown
 * under — the server refuses if the stored comment belongs to another company —
 * and `expectedNote` is the text the person confirmed deleting. The deleter is
 * never part of the input.
 */
export const DeleteCommentInput = z
  .object({
    id: z.string().uuid("That comment could not be found."),
    partyName: z.string().trim().min(1).max(200),
    expectedNote: z.string().max(2000),
  })
  .strict();

/**
 * An edit of any comment on the Commitments page: the Tracker's edit fields plus
 * the company the comment is shown under — the server refuses unless the stored
 * comment belongs to that company and the company is on the Commitments page.
 * The editor is never part of the input.
 */
export const CommitmentCommentEditInput = z
  .object({
    id: EditCommentInput.shape.id,
    companyId: z.string().uuid("Choose a company."),
    expectedNote: EditCommentInput.shape.expectedNote,
    note: EditCommentInput.shape.note,
  })
  .strict();

/** A deletion of any comment on the Commitments page (see CommitmentCommentEditInput); the deleter is never part of the input. */
export const CommitmentCommentDeleteInput = z
  .object({
    id: DeleteCommentInput.shape.id,
    companyId: z.string().uuid("Choose a company."),
    expectedNote: DeleteCommentInput.shape.expectedNote,
  })
  .strict();

/** A follow-up date can't be in the past: it is when you will next chase. */
export function followUpDateError(dateIso: string | null | undefined, todayIso: string): string | null {
  if (!dateIso) return null;
  return dateIso < todayIso ? "The next follow-up date can't be in the past." : null;
}


/**
 * A commitment as submitted by a holder of collection.commitments.edit: which Collection Master
 * company, the committed amount and the committed date. The amount is a decimal
 * STRING checked exactly (lib/collections/money.ts — up to numeric(14,2), at
 * most 2 decimals, more than zero) and comes out as canonical "x.yy" text; no
 * binary floating point decides anything about money. The recorder is never part of the input — the server takes it from the
 * verified session. No rule about past or future dates is applied: none has
 * been given.
 */
/**
 * A part payment as submitted: which company and commitment, the amount received (an exact decimal string, as
 * CommitmentInput's), the total received the person was looking at, and a one-time token for this save.
 */
export const PaymentInput = z
  .object({
    companyId: z.string().uuid("Choose a company."),
    commitmentId: z.string().uuid("Choose a commitment."),
    amount: z.string().trim().regex(AMOUNT_PATTERN, "Enter the amount received in rupees, with at most 2 decimals.").refine((v) => /[1-9]/.test(v), "The amount received must be more than zero."),
    expectedReceived: z.string().regex(AMOUNT_PATTERN, "Reload the page and try again."),
    token: z.string().uuid("Reload the page and try again."),
  })
  .strict();

/** A reviewer's comment on an open escalation. `token` is made once per dialog, so a repeated click can't save it twice. */
export const ReviewerCommentInput = z
  .object({
    escalationId: z.string().uuid("Choose an escalation."),
    note: z.string().trim().min(1, "A comment can't be empty.").max(2000, "Comments are limited to 2,000 characters."),
    token: z.string().uuid("Reload the page and try again."),
  })
  .strict();

export const CommitmentInput = z
  .object({
    companyId: z.string().uuid("Choose a company."),
    amount: z.unknown().transform((v, ctx) => {
      const r = parseAmount(v);
      if (!r.ok) {
        ctx.addIssue({ code: "custom", message: r.error });
        return z.NEVER;
      }
      return r.text;
    }),
    committedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid committed date.")
      .refine(isRealIsoDate, "Use a valid committed date."),
  })
  .strict();
