import type { Metadata } from "next";
import { findCandidateByToken } from "@/lib/hr/candidate-token";
import { filesWithUrls } from "@/lib/hr/candidates/save";
import { InterviewForm } from "@/components/hr/pre-interview/interview-form";
import { saveInterview } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Candidate Interview Form — JMT Drive Solutions",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const candidate = await findCandidateByToken(token);
  return (
    <main className="min-h-screen px-4 py-6" style={{ background: "#F3F6FA" }}>
      <div className="mx-auto max-w-[1080px] grid gap-4">
        <header>
          <div className="text-[10px] uppercase tracking-[0.18em] text-ink-subtle font-bold">JMT Drive Solutions</div>
          <h1 className="mt-1 text-[24px] font-bold text-ink-strong">Candidate Interview Form</h1>
        </header>
        {candidate ? (
          <>
            {candidate.formStatus === "complete" && (
              <p className="rounded-xl bg-[#E9F3FF] text-[#00617E] px-4 py-3 text-[13.5px]">Your form has been submitted. You can still edit it and submit again.</p>
            )}
            <InterviewForm
              initial={{
                fullName: `${candidate.firstName} ${candidate.lastName}`.trim(),
                mobile: candidate.phone ?? "",
                email: candidate.email ?? "",
                ...candidate.formData,
              }}
              files={(await filesWithUrls("candidate", candidate.id)).map(({ id, fileName, url }) => ({ id, fileName, url }))}
              onSave={saveInterview.bind(null, token)}
              uploadUrl={`/interview/${token}/upload`}
            />
          </>
        ) : (
          <p className="rounded-2xl bg-white border border-[#E1E6EB] p-6 text-[14px] text-ink-strong">
            This link is no longer valid. Please ask HR at JMT Drive Solutions to send you a new one.
          </p>
        )}
      </div>
    </main>
  );
}
