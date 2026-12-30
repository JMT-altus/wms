import { HrPage } from "@/components/hr/page-shell";
import { AnalyticsView } from "@/components/hr/pre-interview/analytics-view";
import { requireHrManagerPage } from "@/lib/hr/access";
import { computeAnalytics } from "@/lib/hr/candidates/analytics";
import { listCandidates } from "@/lib/hr/candidates/queries";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  return (
    <HrPage eyebrow="HR · Pre-Interview" title="Hiring Analytics">
      <AnalyticsView a={computeAnalytics(await listCandidates())} />
    </HrPage>
  );
}
