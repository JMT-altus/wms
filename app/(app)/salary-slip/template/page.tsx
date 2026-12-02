import Link from "next/link";
import type { Route } from "next";
import { ArrowLeft, Lock } from "lucide-react";
import { DashboardHeader } from "@/components/layout/header";
import { requireUser } from "@/lib/auth/current";
import { getCapability } from "@/lib/auth/capability";
import { localDateString } from "@/lib/format";
import { getOrgSettings } from "@/lib/queries/org-settings";
import { latestTemplate, listTemplateVersions, slipTemplatesReady } from "@/lib/queries/salary-slip-templates";
import { PAGE_GROUND } from "@/components/attendance/overview/theme";
import { NAVY, SLATE, SURFACE } from "@/components/salary/ui";
import { SalarySlipTemplateEditor } from "@/components/salary/slip-template-editor";

export const dynamic = "force-dynamic";

/**
 * HR and Salary → Salary Slip Template (moved from Employees → Salary Slip at the same URL; the layout's module guard is
 * HR and Salary's). Only for someone granted the sensitive `salary.slip.template` permission in Field Permissions (no
 * admin or super-admin holds it otherwise); anyone else is told so plainly. The editor previews
 * with invented figures — it never shows anyone's salary — and every save is checked again on the server.
 */
export default async function SalarySlipTemplatePage() {
  const me = await requireUser();
  const proof = await getCapability("salary.slip.template");
  const head = <DashboardHeader generatedAt={new Date()} title="HR and Salary ▸ Salary Slip Template" fullWidth />;
  if (!proof) {
    return (
      <>
        {head}
        <div style={{ background: PAGE_GROUND }}>
          <main className="w-full px-6 pt-6 pb-10 max-md:px-4 lg:px-8">
            <section role="alert" className="mx-auto max-w-[640px] p-8 max-md:p-5" style={SURFACE}>
              <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.1em]" style={{ color: SLATE }}>
                <Lock size={14} aria-hidden /> Access denied
              </p>
              <h1 className="mt-2 text-[20px] font-bold" style={{ color: NAVY }}>
                You don&apos;t have access to the salary slip template.
              </h1>
              <p className="mt-2 text-[14px]" style={{ color: SLATE }}>
                Editing it needs the “Salary slip template — Edit and save” permission, which a super-admin grants to a person in Admin &amp; Master Setup → Field Permissions. Your own salary slips are on the Salary Slip page.
              </p>
              <Link href={"/salary-slip" as Route} className="mt-5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold hover:underline" style={{ color: NAVY }}>
                <ArrowLeft size={14} aria-hidden /> Back to Salary Slip
              </Link>
            </section>
          </main>
        </div>
      </>
    );
  }
  const [ready, versions, latest, org] = await Promise.all([slipTemplatesReady(), listTemplateVersions(), latestTemplate(), getOrgSettings()]);
  const sampleMonth = localDateString(me.timezone || "Asia/Kolkata").slice(0, 7);
  return (
    <>
      {head}
      <div style={{ background: PAGE_GROUND }}>
        <main className="w-full px-6 pt-4 pb-10 max-md:px-4 lg:px-8 grid grid-cols-[minmax(0,1fr)] gap-4">
          <section aria-labelledby="tpl-title">
            <h1 id="tpl-title" style={{ color: NAVY }}>
              Salary slip template
            </h1>
            <p className="mt-1 max-w-[80ch] text-[12.5px]" style={{ color: SLATE }}>
              How salary slips look in View slip and the downloaded PDF. Only the layout changes — every figure is always the salary run&apos;s own.
            </p>
          </section>
          <SalarySlipTemplateEditor
            initial={latest.template}
            savedVersionNo={latest.versionNo}
            versions={versions.map((v) => ({ versionNo: v.versionNo, createdAt: v.createdAt.toISOString(), createdByName: v.createdByName, appliesToEarlier: v.appliesToEarlier }))}
            ready={ready}
            orgCompanyName={org.companyName}
            sampleMonth={sampleMonth}
          />
        </main>
      </div>
    </>
  );
}
