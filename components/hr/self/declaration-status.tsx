import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, FileSignature, XCircle } from "lucide-react";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { latestRecord } from "@/lib/hr/self/data";
import { fmtDate } from "@/lib/dates";
import { DeclarationOverview } from "@/app/(app)/hr/my-declaration/overview";
import { HrPage, HR_GRADIENT } from "../page-shell";
import { btnPrimary, btnSecondary, card } from "../ui";

export async function DeclarationStatusPage(_props: { searchParams: Record<string, string | undefined> }) {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const record = await latestRecord("declaration", me.id);
  const signed = record?.status === "submitted";
  const manager = await canManageHr(me);

  return (
    <HrPage eyebrow="HR · During Employment" title="Declaration Status">
      <section className={`${card} grid justify-items-center gap-3 px-5 py-10 text-center`} style={{ backgroundImage: signed ? "linear-gradient(180deg, #F0F8FF 0%, #FFFFFF 60%)" : "linear-gradient(180deg, #EDF5FF 0%, #FFFFFF 60%)" }}>
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white shadow-[0_6px_16px_-8px_rgba(26,55,72,0.4)]" style={{ color: signed ? "#00617E" : "#0077AB" }}><FileSignature size={26} aria-hidden /></span>
        <h2 className="text-[18px] font-bold text-ink-strong">Declaration Letter Signed</h2>
        <p className="inline-flex items-center gap-1.5 text-[22px] font-bold" style={{ color: signed ? "#00617E" : "#2A53B2" }}>
          {signed ? <CheckCircle2 size={24} aria-hidden /> : <XCircle size={24} aria-hidden />} {signed ? "Yes" : "No"}
        </p>
        <p className="text-[14px] text-ink-muted">
          {signed ? `Your signed copy was filed on ${fmtDate(record.submittedAt)}.` : "You haven't signed your declaration yet."}
        </p>
        <Link href={"/hr/my-declaration" as Route} className={signed ? btnSecondary : btnPrimary} style={signed ? undefined : { background: HR_GRADIENT }}>
          {signed ? "View my declaration" : "Sign it Now"}
        </Link>
      </section>
      {manager && <DeclarationOverview />}
    </HrPage>
  );
}
