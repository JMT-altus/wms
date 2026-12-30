import type { ReactNode } from "react";
import { headers } from "next/headers";
import { HrPage } from "@/components/hr/page-shell";
import { card } from "@/components/hr/ui";
import { requireUser } from "@/lib/auth/current";
import { hrSchemaReady } from "@/lib/hr/schema-ready";

/** HR pages that need none of the 0147 tables (Policies hides its own new parts until then). */
const WITHOUT_NEW_TABLES = ["/hr/policies", "/hr/attendance-import", "/hr/attendance-correction", "/hr/holidays"];

/**
 * The migration gate for every HR page. A template, not a layout: a layout is rendered once and kept while the user
 * moves between HR pages, so a gate there was decided by the first page opened and never asked again. A template is
 * rendered for each page, so each page gets its own answer.
 */
export default async function HrTemplate({ children }: { children: ReactNode }) {
  await requireUser();
  const pathname = (await headers()).get("x-pathname") ?? "";
  if (WITHOUT_NEW_TABLES.some((p) => pathname === p) || (await hrSchemaReady())) return children;
  return (
    <HrPage title="One database step left">
      <section className={`${card} p-8 text-center max-sm:p-5`}>
        <p className="text-[15px] font-bold text-ink-strong">This page needs migration 0147</p>
        <p className="mt-1 text-[13.5px] text-ink-muted">
          An administrator needs to run <code>db/migrations/0147_hr_module.sql</code> on the database. It only adds new tables.
        </p>
      </section>
    </HrPage>
  );
}
