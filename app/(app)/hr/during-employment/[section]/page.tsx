import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/current";
import { LetterPage } from "@/components/hr/letter-page";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import { DURING_EMPLOYMENT_SECTIONS } from "@/lib/hr/during-employment";
import { DeclarationStatusPage } from "@/components/hr/self/declaration-status";
import { InductionPage } from "@/components/hr/self/induction";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireUser();
  const { section } = await params;
  if (!DURING_EMPLOYMENT_SECTIONS.some((s) => s.slug === section)) notFound();
  if (section === "declaration-status") return <DeclarationStatusPage searchParams={await searchParams} />;
  if (section === "induction") return <InductionPage searchParams={await searchParams} />;
  const template = LETTER_TEMPLATES[section];
  if (!template) notFound();
  return <LetterPage template={template} group="During Employment" />;
}
