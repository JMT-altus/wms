import { HrPage } from "@/components/hr/page-shell";
import { CandidateList } from "@/components/hr/pre-interview/candidate-list";
import { requireHrManagerPage } from "@/lib/hr/access";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  return (
    <HrPage eyebrow="HR · Pre-Interview" title="Rejected Candidates">
      <CandidateList stage="rejected" empty="No candidate has been rejected." />
    </HrPage>
  );
}
