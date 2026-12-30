import * as React from "react";
import { DashboardHeader } from "@/components/layout/header";
import { PageBanner } from "./page-banner";
import { HR_GROUND } from "./ui";

export { HR_GRADIENT, HR_LINE } from "./ui";

/** The frame every HR page sits in: the app header, a warm ground, one content width and one title block. */
export function HrPage({
  eyebrow = "HR",
  title,
  subtitle,
  actions,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <div className="print:hidden">
        <DashboardHeader generatedAt={new Date()} />
      </div>
      <div style={{ background: HR_GROUND }} className="min-h-[calc(100dvh-var(--app-header-h))] print:min-h-0 print:![background:#fff]">
        <main className="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-3 px-4 pt-3 pb-8 sm:gap-4 sm:px-6 sm:pt-4 lg:px-8 print:p-0 [&>*]:motion-safe:animate-[fadeUp_.4s_ease-out_backwards] [&>*:nth-child(3)]:[animation-delay:60ms] [&>*:nth-child(n+4)]:[animation-delay:120ms]">
          <PageBanner eyebrow={eyebrow} title={title} subtitle={subtitle} actions={actions} />
          {children}
        </main>
      </div>
    </>
  );
}
