import { HrPage } from "@/components/hr/page-shell";
import { FilledForms } from "@/components/hr/admin/filled-forms";
import { requireHrManagerPage } from "@/lib/hr/access";
import { listFormRows } from "@/lib/hr/admin/records";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const rows = await listFormRows();
  return (
    <HrPage title="All Filled Forms" subtitle="Every saved HR form and issued letter.">
      <FilledForms rows={rows} />
    </HrPage>
  );
}
