import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/current";
import { LetterPage } from "@/components/hr/letter-page";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import { APPRAISAL_LETTER_SECTIONS } from "@/lib/hr/appraisal-letters";
import { AppraisalPage } from "@/components/hr/self/appraisal";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireUser();
  const { section } = await params;
  if (!APPRAISAL_LETTER_SECTIONS.some((s) => s.slug === section)) notFound();
  if (section === "appraisal") return <AppraisalPage searchParams={await searchParams} />;
  const template = LETTER_TEMPLATES[section];
  if (!template) notFound();
  return <LetterPage template={template} group="Appraisal Letters" />;
}
