import Link from "next/link";
import type { Route } from "next";
import { ArrowLeft, Download } from "lucide-react";
import type { SlipModel } from "@/lib/salary/slip-model";
import { BORDER, NAVY } from "@/components/attendance/overview/theme";
import { SlipSheet } from "@/components/salary/slip-sheet";
import { PrintButton } from "./print-button";

/**
 * The salary statement for one run — View slip. The sheet is the run's slip as the saved template lays it out
 * (components/salary/slip-sheet.tsx), the same model the PDF is drawn from (/salary/payslip), so the two match. The
 * toolbar hides in print; the sheet prints at A4 width.
 */
export function SalaryStatement({ runId, model, backHref, backLabel = "Back to My Salary" }: { runId: string; model: SlipModel; backHref: string; backLabel?: string }) {
  return (
    <article className="mx-auto w-full max-w-[920px] print:max-w-none" aria-label="Salary slip">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={backHref as Route} className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold hover:underline" style={{ color: NAVY }}>
          <ArrowLeft size={15} aria-hidden /> {backLabel}
        </Link>
        <div className="flex items-center gap-2">
          <a href={`/salary/payslip/${runId}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-semibold" style={{ border: `1px solid ${BORDER}`, color: NAVY }}>
            <Download size={14} aria-hidden /> Download PDF
          </a>
          <PrintButton />
        </div>
      </div>
      <div className="flex justify-center overflow-x-auto rounded-xl bg-white print:block print:rounded-none" style={{ border: `1px solid ${BORDER}` }}>
        <SlipSheet model={model} />
      </div>
    </article>
  );
}
