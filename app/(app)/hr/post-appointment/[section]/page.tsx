import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/current";
import { LetterPage } from "@/components/hr/letter-page";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import { POST_APPOINTMENT_SECTIONS } from "@/lib/hr/post-appointment";
import { CandidateRecords } from "@/components/hr/pre-interview/candidate-records";
import { OnboardingPage } from "@/components/hr/self/onboarding";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireUser();
  const { section } = await params;
  if (!POST_APPOINTMENT_SECTIONS.some((s) => s.slug === section)) notFound();
  if (section === "candidate-records") return <CandidateRecords />;
  if (section === "onboarding-form") return <OnboardingPage searchParams={await searchParams} />;
  const template = LETTER_TEMPLATES[section];
  if (!template) notFound();
  return <LetterPage template={template} group="Post-Appointment" />;
}
