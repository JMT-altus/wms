import { notFound } from "next/navigation";
import { DashboardHeader } from "@/components/layout/header";
import { PageBanner } from "@/components/hr/page-banner";
import { LetterEditor } from "@/components/hr/letter-editor";
import { HR_GROUND as PAGE_GROUND } from "@/components/hr/ui";
import { requireHrManagerPage } from "@/lib/hr/access";
import { loadLetterContext } from "@/lib/hr/letters/data";
import { loadDesign } from "@/lib/hr/letters/design-store";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import { POST_APPOINTMENT_SECTIONS, postAppointmentHref } from "@/lib/hr/post-appointment";
import { POST_INTERVIEW_SECTIONS, postInterviewHref } from "@/lib/hr/post-interview";
import { DURING_EMPLOYMENT_SECTIONS, duringEmploymentHref } from "@/lib/hr/during-employment";
import { APPRAISAL_LETTER_SECTIONS, appraisalLetterHref } from "@/lib/hr/appraisal-letters";
import { EXIT_SECTIONS, exitHref } from "@/lib/hr/exit";

export const dynamic = "force-dynamic";

/** The page a template belongs to, for the "Back" link. */
function letterHref(key: string): string {
  const groups = [
    [POST_INTERVIEW_SECTIONS, postInterviewHref],
    [POST_APPOINTMENT_SECTIONS, postAppointmentHref],
    [DURING_EMPLOYMENT_SECTIONS, duringEmploymentHref],
    [APPRAISAL_LETTER_SECTIONS, appraisalLetterHref],
    [EXIT_SECTIONS, exitHref],
  ] as const;
  for (const [sections, href] of groups) if (sections.some((s) => s.slug === key)) return (href as (slug: string) => string)(key);
  return "/hr/policies";
}

export default async function LetterTemplatePage({ params }: { params: Promise<{ key: string }> }) {
  await requireHrManagerPage();
  const { key } = await params;
  const template = Object.hasOwn(LETTER_TEMPLATES, key) ? LETTER_TEMPLATES[key] : undefined;
  if (!template) notFound();
  const [{ design, versions }, ctx] = await Promise.all([loadDesign(template), loadLetterContext([])]);
  return (
    <>
      <DashboardHeader generatedAt={new Date()} title={`HR and Salary ▸ ${template.title} Template`} fullWidth />
      <div style={{ background: PAGE_GROUND }}>
        <main className="w-full px-6 pt-4 pb-10 max-md:px-4 lg:px-8 grid grid-cols-[minmax(0,1fr)] gap-4">
          <PageBanner eyebrow="Letter template" title={`${template.title} template`} themeKey="template" headingId="tpl-title" subtitle="How this letter looks and what it says. Saving changes the letter from now on; letters already saved or emailed keep their text." />
          <LetterEditor key={versions.length} templateKey={key} title={template.title} initial={design} fallback={template} versions={versions} entity={ctx.entities[0]!} backHref={letterHref(key)} />
        </main>
      </div>
    </>
  );
}
