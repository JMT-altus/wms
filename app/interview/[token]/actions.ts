"use server";

import { findCandidateByToken } from "@/lib/hr/candidate-token";
import { rateLimitOrError } from "@/lib/rate-limit";
import { saveInterviewForm } from "@/lib/hr/candidates/save";

/** Public: the link token is the only authority, and it reaches only its own candidate's form. */
export async function saveInterview(token: string, values: Record<string, unknown>, submit: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const candidate = typeof token === "string" ? await findCandidateByToken(token) : null;
  if (!candidate) return { ok: false, error: "This link is no longer valid. Ask HR for a new one." };
  const limited = rateLimitOrError(`interview:${candidate.id}`, "write");
  if (limited) return limited;
  return saveInterviewForm(candidate, values, submit === true);
}
