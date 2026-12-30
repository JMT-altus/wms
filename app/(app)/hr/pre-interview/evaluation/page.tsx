import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { UserRound } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { card } from "@/components/hr/ui";
import { CandidatePicker } from "@/components/hr/pre-interview/candidate-picker";
import { EvaluationSheet } from "@/components/hr/pre-interview/evaluation-sheet";
import { requireHrManagerPage } from "@/lib/hr/access";
import { candidateName, candidateOption, getCandidate, listCandidates } from "@/lib/hr/candidates/queries";
import { readEvaluation, readManagement } from "@/lib/hr/candidates/evaluation";
import { preInterviewHref } from "@/lib/hr/pre-interview";
import { db } from "@/lib/db";
import { employees } from "@/db/schema";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requireHrManagerPage();
  const { id } = await searchParams;
  const [all, candidate] = await Promise.all([listCandidates(), getCandidate(id)]);
  if (id && !candidate) notFound();
  const staff = candidate
    ? await db.select({ name: employees.name }).from(employees).where(and(eq(employees.isActive, true))).orderBy(asc(employees.name))
    : [];
  const form = (candidate?.formData ?? {}) as Record<string, unknown>;
  const text = (k: string) => (typeof form[k] === "string" ? (form[k] as string) : "");
  return (
    <HrPage eyebrow="HR · Pre-Interview" title="Candidate Evaluation Checklist">
      <CandidatePicker options={all.map(candidateOption)} value={candidate?.id ?? ""} basePath={preInterviewHref("evaluation")} allowNew />
      {candidate ? (
        <EvaluationSheet
          key={candidate.id}
          candidate={{ id: candidate.id, name: candidateName(candidate), position: candidate.position ?? "", stage: candidate.stage, formProgress: candidate.formProgress }}
          evaluation={readEvaluation(candidate.evaluation)}
          management={readManagement(candidate.management)}
          me={me.name}
          interviewers={staff.map((s) => s.name)}
          linkable={all.filter((c) => c.id !== candidate.id && c.formProgress > 0 && !Object.keys(c.evaluation).length).map(candidateOption)}
          context={{ position: candidate.position ?? "", functionName: text("function"), currentSalary: text("totalSalary") }}
        />
      ) : (
        <div className={`${card} p-10 grid justify-items-center gap-2 text-center`}>
          <UserRound size={32} aria-hidden className="text-ink-subtle" />
          <h2 className="text-[17px] font-bold text-ink-strong">Choose a candidate to begin</h2>
          <p className="max-w-md text-[13.5px] text-ink-muted">Pick someone above and the full instrument — pre-requisites, competency ratings and the composite recommendation — opens up, autosaving as you fill it.</p>
        </div>
      )}
    </HrPage>
  );
}
