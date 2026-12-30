import { requireHrManagerPage } from "@/lib/hr/access";
import { HrPage } from "../page-shell";
import { CandidateList } from "./candidate-list";

export async function CandidateRecords() {
  await requireHrManagerPage();
  return (
    <HrPage eyebrow="HR · Post-Appointment" title="Candidate Records" subtitle="Every candidate on file, whatever their status.">
      <CandidateList records empty="No candidates yet. Start one from the Candidate Interview Form." />
    </HrPage>
  );
}
