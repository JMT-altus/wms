import { notFound } from "next/navigation";
import { UserRound } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { card } from "@/components/hr/ui";
import { CandidatePicker } from "@/components/hr/pre-interview/candidate-picker";
import { Comparison } from "@/components/hr/pre-interview/comparison";
import { ManagementWorkspace } from "@/components/hr/pre-interview/management-workspace";
import { requireHrManagerPage } from "@/lib/hr/access";
import { candidateOption, getCandidate, listCandidates } from "@/lib/hr/candidates/queries";
import { filesWithUrls } from "@/lib/hr/candidates/save";
import { readEvaluation, readManagement } from "@/lib/hr/candidates/evaluation";
import { preInterviewHref } from "@/lib/hr/pre-interview";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireHrManagerPage();
  const { id } = await searchParams;
  const [all, candidate] = await Promise.all([listCandidates(), getCandidate(id)]);
  if (id && !candidate) notFound();
  return (
    <HrPage eyebrow="HR · Pre-Interview" title="Management Assessment">
      <CandidatePicker options={all.map(candidateOption)} value={candidate?.id ?? ""} basePath={preInterviewHref("management-assessment")} hint="Choose who you assessed to begin." />
      {candidate ? (
        <>
          <ManagementWorkspace key={candidate.id} candidateId={candidate.id} initial={readManagement(candidate.management)} attachments={await filesWithUrls("assessment", candidate.id)} />
          <Comparison evaluation={readEvaluation(candidate.evaluation)} management={readManagement(candidate.management)} />
        </>
      ) : (
        <div className={`${card} p-10 grid justify-items-center gap-2 text-center`}>
          <UserRound size={32} aria-hidden className="text-ink-subtle" />
          <h2 className="text-[17px] font-bold text-ink-strong">Pick a candidate to begin</h2>
          <p className="max-w-md text-[13.5px] text-ink-muted">Select who you assessed above. The ratings, notes, recorder and attachment workspace unlocks here.</p>
        </div>
      )}
    </HrPage>
  );
}
