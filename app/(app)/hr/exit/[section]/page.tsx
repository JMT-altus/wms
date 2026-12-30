import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/current";
import { LetterPage } from "@/components/hr/letter-page";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import { EXIT_SECTIONS } from "@/lib/hr/exit";
import { ExitInterviewPage } from "@/components/hr/self/exit-interview";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireUser();
  const { section } = await params;
  if (!EXIT_SECTIONS.some((s) => s.slug === section)) notFound();
  if (section === "exit-interview-handover") return <ExitInterviewPage searchParams={await searchParams} />;
  const template = LETTER_TEMPLATES[section];
  if (!template) notFound();
  return <LetterPage template={template} group="Exit" />;
}
