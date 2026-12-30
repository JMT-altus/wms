import { NextResponse } from "next/server";
import { findCandidateByToken } from "@/lib/hr/candidate-token";
import { rateLimitOrError } from "@/lib/rate-limit";
import { FORM_FILE_MAX_BYTES, saveInterviewUpload } from "@/lib/hr/candidates/save";

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** Public upload: authorized by the link token alone, limited to the form's own file fields. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const candidate = await findCandidateByToken((await params).token);
  if (!candidate) return fail("This link is no longer valid.", 404);
  const limited = rateLimitOrError(`interview:${candidate.id}`, "write");
  if (limited) return fail(limited.error, 429);
  const length = Number(request.headers.get("content-length"));
  if (!length || length > FORM_FILE_MAX_BYTES + 64 * 1024) return fail("File exceeds 4 MB.", 413);
  return NextResponse.json(await saveInterviewUpload(candidate.id, await request.formData(), null));
}
