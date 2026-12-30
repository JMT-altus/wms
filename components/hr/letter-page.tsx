import { HrPage } from "./page-shell";
import { LetterStudio } from "./letter-studio";
import { requireHrManagerPage } from "@/lib/hr/access";
import { loadLetterContext } from "@/lib/hr/letters/data";
import { loadDesign } from "@/lib/hr/letters/design-store";
import { btnSecondary } from "./ui";
import Link from "next/link";
import type { Route } from "next";
import { FilePenLine } from "lucide-react";
import type { LetterTemplate } from "@/lib/hr/letters/types";

/** The page every letter route renders. */
export async function LetterPage({ template, group }: { template: LetterTemplate; group: string }) {
  await requireHrManagerPage();
  const [ctx, { design }] = await Promise.all([loadLetterContext(template.recipients), loadDesign(template)]);
  return (
    <HrPage eyebrow={`HR · ${group}${template.num ? ` · ${template.num}` : ""}`} title={template.title}
      actions={<Link href={`/hr/templates/${template.key}` as Route} className={btnSecondary}><FilePenLine size={15} aria-hidden /> Edit template</Link>}
    >
      <LetterStudio key={template.key} template={template} design={design} {...ctx} />
    </HrPage>
  );
}
