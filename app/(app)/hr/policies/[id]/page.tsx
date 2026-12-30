import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { SignPolicy } from "@/components/hr/admin/sign-policy";
import { CheckCircle2 } from "lucide-react";
import { btnSecondary, card } from "@/components/hr/ui";
import { db } from "@/lib/db";
import { employees, hrPolicies, hrPolicySignatures } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { fmtDateTime } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [policy] = await db.select().from(hrPolicies).where(eq(hrPolicies.id, id)).limit(1);
  const manager = await canManageHr(me);
  if (!policy || policy.category !== "firm" || (policy.status !== "published" && !manager)) notFound();

  const signatures = await db
    .select({ employeeId: hrPolicySignatures.employeeId, name: employees.name, signedName: hrPolicySignatures.signedName, signedAt: hrPolicySignatures.signedAt })
    .from(hrPolicySignatures)
    .innerJoin(employees, eq(hrPolicySignatures.employeeId, employees.id))
    .where(and(eq(hrPolicySignatures.policyId, policy.id), eq(hrPolicySignatures.version, policy.version)));
  const mine = signatures.find((s) => s.employeeId === me.id);

  return (
    <HrPage
      eyebrow={`HR · Policy · Version ${policy.version}`}
      title={policy.title}
      subtitle={policy.description}
      actions={<Link href="/hr/policies" className={btnSecondary}>Back to Policies</Link>}
    >
      <article className={`${card} whitespace-pre-wrap break-words p-6 text-[14.5px] leading-[1.75] text-ink-strong max-md:p-4 mx-auto w-full max-w-[860px]`}>
        {policy.body || "No text has been written yet."}
      </article>
      {policy.status === "published" &&
        (mine ? (
          <p className={`${card} mx-auto flex w-full max-w-[860px] items-center gap-3 !border-[#B7E1F3] !bg-[#F2F9FF] p-4 text-[14px] text-ink-strong sm:p-5`}>
            <CheckCircle2 size={20} aria-hidden className="shrink-0 text-[#00617E]" />
            <span>Signed as <strong>{mine.signedName}</strong> on {fmtDateTime(mine.signedAt)}.</span>
          </p>
        ) : (
          <SignPolicy id={policy.id} version={policy.version} />
        ))}
      {manager && (
        <section className={`${card} mx-auto w-full max-w-[860px] p-4 sm:p-5`}>
          <h2 className="text-[16px] font-bold text-ink-strong">Signed ({signatures.length})</h2>
          {signatures.length === 0 ? (
            <p className="mt-1 text-[13.5px] text-ink-muted">Nobody has signed this version yet.</p>
          ) : (
            <ul className="mt-2">
              {signatures.map((s) => (
                <li key={s.employeeId} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 border-t border-[#E1E6EB] py-2 text-[13.5px] text-ink-strong">
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-ink-subtle tabular-nums">{fmtDateTime(s.signedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </HrPage>
  );
}
