import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { btnSecondary } from "@/components/hr/ui";
import { InterviewForm } from "@/components/hr/pre-interview/interview-form";
import { InterviewLanding } from "@/components/hr/pre-interview/landing";
import { requireHrManagerPage } from "@/lib/hr/access";
import { candidateName, getCandidate, listCandidates } from "@/lib/hr/candidates/queries";
import { filesWithUrls } from "@/lib/hr/candidates/save";
import { preInterviewHref } from "@/lib/hr/pre-interview";
import { fmtDateTime } from "@/lib/dates";
import { saveCandidateForm } from "../actions";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireHrManagerPage();
  const { id } = await searchParams;
  if (!id) {
    const drafts = (await listCandidates()).filter((c) => c.formStatus === "draft");
    return (
      <HrPage eyebrow="HR · Pre-Interview" title="Candidate Interview Form">
        <InterviewLanding drafts={drafts.map((c) => ({ id: c.id, name: candidateName(c), progress: c.formProgress, edited: fmtDateTime(c.updatedAt) }))} />
      </HrPage>
    );
  }
  const candidate = await getCandidate(id);
  if (!candidate) notFound();
  return (
    <HrPage
      eyebrow="HR · Pre-Interview"
      title="Candidate Interview Form"
      subtitle={candidateName(candidate)}
      actions={<Link className={btnSecondary} href={preInterviewHref("interview-form") as never}><ArrowLeft size={15} aria-hidden /> Back</Link>}
    >
      <InterviewForm
        key={candidate.id}
        initial={{
          fullName: `${candidate.firstName} ${candidate.lastName}`.trim(),
          mobile: candidate.phone ?? "",
          email: candidate.email ?? "",
          ...candidate.formData,
        }}
        files={(await filesWithUrls("candidate", candidate.id)).map((f) => ({ id: f.id, fileName: f.fileName, url: f.url }))}
        onSave={saveCandidateForm.bind(null, candidate.id)}
        uploadUrl={`/hr/pre-interview/upload?id=${candidate.id}`}
      />
    </HrPage>
  );
}
