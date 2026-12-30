import { DashboardHeader } from "@/components/layout/header";
import { GlossaryBrowser } from "@/components/glossary/glossary-browser";
import { requireUser } from "@/lib/auth/current";

export const metadata = { title: "Glossary" };

export default async function GlossaryPage() {
  await requireUser();
  return (
    <>
      <DashboardHeader generatedAt={new Date()} title="WMS ▸ Glossary" fullWidth />
      <main className="w-full px-6 pt-4 pb-10 max-md:px-4 lg:px-8">
        <GlossaryBrowser />
      </main>
    </>
  );
}
