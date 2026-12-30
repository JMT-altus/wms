import { HrPage } from "@/components/hr/page-shell";
import { CandidateList } from "@/components/hr/pre-interview/candidate-list";
import { requireHrManagerPage } from "@/lib/hr/access";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  return (
    <HrPage eyebrow="HR · Pre-Interview" title="Selected Candidates">
      <CandidateList stage="hired" empty="No candidate has been hired yet." />
    </HrPage>
  );
}
