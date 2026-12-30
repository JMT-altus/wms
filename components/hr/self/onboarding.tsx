import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { filesWithUrls, latestRecord, loadStaff } from "@/lib/hr/self/data";
import { fmtDate } from "@/lib/dates";
import { HrPage } from "../page-shell";
import { badge, badgeTone, card } from "../ui";
import { ParamSelect } from "./person-picker";
import { OnboardingClient } from "./onboarding-client";

export async function OnboardingPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const manager = await canManageHr(me);
  const staff = await loadStaff();
  const id = searchParams.employee || me.id;
  if (id !== me.id && !manager) notFound();
  const person = staff.find((s) => s.id === id);
  if (!person) notFound();
  const record = await latestRecord("onboarding", id);
  const files = record ? await filesWithUrls(record.id) : [];
  const submitted = record?.status === "submitted";

  return (
    <HrPage eyebrow="HR · Post-Appointment" title="Onboarding Form" subtitle="The joining data form: personal, family, address, identity and bank details.">
      <div className={`${card} flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5`}>
        <div className="min-w-0 flex-1 basis-[240px]">
          <div className="text-[16px] font-bold text-ink-strong [overflow-wrap:anywhere]">Onboarding · {person.name}</div>
          <p className="mt-1 text-[13px] text-ink-muted">
            <span className={`${badge} ${submitted ? badgeTone.green : record ? badgeTone.amber : badgeTone.grey}`}>
              {submitted ? "Submitted" : record ? "Draft" : "Not started"}
            </span>{" "}
            {submitted ? `${fmtDate(record.submittedAt)} - update any answer below.` : "Fill in the form, save a draft any time, then submit."}
          </p>
        </div>
        {manager && (
          <ParamSelect
            path="/hr/post-appointment/onboarding-form"
            name="employee"
            label="Employee"
            value={id}
            options={staff.filter((s) => s.isActive || s.id === id).map((s) => ({ value: s.id, label: s.name }))}
          />
        )}
      </div>
      <OnboardingClient key={id} employeeId={id} initial={(record?.data as Record<string, unknown>) ?? {}} files={files} />
    </HrPage>
  );
}
