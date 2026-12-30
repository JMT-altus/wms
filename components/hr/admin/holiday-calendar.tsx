"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Flag, Plus, Printer, Trash2 } from "lucide-react";
import { addHrHoliday, deleteHrHoliday } from "@/app/(app)/hr/holidays/actions";
import { MONTH_LONG, MONTH_SHORT, WEEKDAY_LONG } from "@/lib/dates";
import { confirmToast } from "@/lib/confirm";
import { HR_GRADIENT } from "./gradient";
import { badge, badgeTone, btnIcon, btnPrimary, btnSecondary, card, field, label } from "../ui";
import { Chips } from "./chips";
import { FormModal, useAction } from "./modal";

interface Holiday {
  id: string;
  date: string;
  label: string;
  optional: boolean;
}

const DISCRETION = [
  "The Firm may require certain employees to work on any notified public holiday based on business requirements, while granting them a compensatory holiday or any other benefit as determined by the Firm and applicable law.",
  "The Firm may grant different holidays, substitute holidays, restricted holidays, or other leave arrangements to different employees or groups of employees based on operational needs, client requirements, location, religion, or any other relevant business consideration.",
  "Any exception, relaxation, concession, substitute holiday, additional holiday, or special leave arrangement granted to an employee shall be purely discretionary and shall not constitute a precedent or create any contractual, statutory, legal, equitable, or vested right or entitlement for that employee or any other employee.",
  "JMT Drive Solutions reserves the right to modify, substitute, add, remove, or reschedule holidays, or revise the holiday calendar at any time to comply with applicable law or meet business requirements.",
  "Where a notified public holiday falls on a weekly off, no substitute holiday shall be provided unless expressly approved by the Firm or required under applicable law.",
  "All decisions of the Firm relating to the applicability of holidays, grant of exceptions, substitute holidays, or interpretation of this Policy shall be final and binding, subject to applicable law.",
];

const weekday = (ymd: string) => WEEKDAY_LONG[new Date(`${ymd}T00:00:00Z`).getUTCDay()];

export function HolidayCalendar({ holidays, canManage, today }: { holidays: Holiday[]; canManage: boolean; today: string }) {
  const [view, setView] = React.useState<"month" | "upcoming">("month");
  // Opens on the month of the next holiday.
  const [month, setMonth] = React.useState(() => (holidays.find((h) => h.date >= today)?.date ?? today).slice(0, 7));
  const [adding, setAdding] = React.useState(false);
  const { busy, run } = useAction();

  const shown = holidays.filter((h) => (view === "month" ? h.date.startsWith(month) : h.date >= today));
  const [y, m] = month.split("-").map(Number) as [number, number];
  const step = (by: number) => {
    const n = y * 12 + (m - 1) + by;
    setMonth(`${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`);
  };

  const remove = async (h: Holiday) => {
    const ok = await confirmToast({
      message: `Delete ${h.label}?\n\nAttendance stops treating ${h.date} as a holiday${h.date < today ? ", which re-grades a past day" : ""}.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (ok) await run(() => deleteHrHoliday(h.id), "Holiday deleted.");
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2 p-3 print:hidden`}>
        <Chips label="View" value={view} onChange={setView} options={[{ value: "month", label: "Month" }, { value: "upcoming", label: "All upcoming" }]} />
        {canManage && (
          <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} onClick={() => setAdding(true)}>
            <Plus size={15} aria-hidden /> Add Holiday
          </button>
        )}
        <button type="button" className={btnSecondary} onClick={() => window.print()}>
          <Printer size={15} aria-hidden /> Print Calendar
        </button>
        {view === "month" && (
          <div className="ml-auto flex items-center gap-2 max-sm:ml-0 max-sm:w-full max-sm:justify-between">
            <button type="button" className={btnIcon} aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft size={15} /></button>
            <span className="flex min-w-[130px] items-center justify-center gap-2 text-center text-[14px] font-bold text-ink-strong" aria-live="polite">{MONTH_LONG[m - 1]} {y}
              <span className={`${badge} bg-[#E3F1FF] text-[#2441BA]`}>{shown.length}</span>
            </span>
            <button type="button" className={btnIcon} aria-label="Next month" onClick={() => step(1)}><ChevronRight size={15} /></button>
          </div>
        )}
      </div>

      <h2 className="hidden print:block text-[18px] font-bold">
        JMT Drive Solutions: {view === "month" ? `Holidays, ${MONTH_LONG[m - 1]} ${y}` : "Upcoming holidays"}
      </h2>

      {shown.length === 0 ? (
        <p className={`${card} px-5 py-12 text-center text-[14px] text-ink-muted`}>
          {view === "month" ? "No holidays this month." : "No upcoming holidays have been added."}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {shown.map((h) => (
            <li key={h.id} className={`${card} flex items-center gap-3 break-inside-avoid p-4 ${h.date < today ? "opacity-70" : ""}`}>
              <span className="grid w-14 shrink-0 place-items-center rounded-xl py-1.5 text-white shadow-[0_8px_16px_-10px_rgba(26,55,72,0.6)] print:border print:!text-black print:shadow-none" style={{ background: h.optional ? "linear-gradient(135deg, #70C8FF, #5D8DF8)" : HR_GRADIENT }}>
                <span className="text-[10px] font-bold uppercase">{MONTH_SHORT[Number(h.date.slice(5, 7)) - 1]}</span>
                <span className="text-[20px] font-bold leading-none">{Number(h.date.slice(8))}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-bold text-ink-strong">{h.label}</span>
                <span className="block text-[12.5px] text-ink-subtle">{weekday(h.date)}, {h.date.slice(0, 4)}</span>
                <span className={`${badge} mt-1 gap-1 ${h.optional ? badgeTone.amber : badgeTone.blue}`}>
                  <Flag size={11} aria-hidden /> {h.optional ? "Optional" : "Public"}
                </span>
              </span>
              {canManage && (
                <button type="button" className={`${btnIcon} hover:!border-[#BDD0F3] hover:!bg-[#E1EEFB] hover:!text-[#2A53B2] print:hidden`} disabled={busy} aria-label={`Delete ${h.label}`} onClick={() => void remove(h)}><Trash2 size={14} /></button>
              )}
            </li>
          ))}
        </ul>
      )}

      <section className={`${card} p-4 text-[13.5px] leading-relaxed text-ink-strong sm:p-6`}>
        <h2 className="text-[16px] font-bold">Management Discretion Regarding Holidays</h2>
        <p className="mt-2">
          Considering the nature of JMT Drive Solutions&apos; business, operational requirements, client commitments, employee roles, work
          locations, and the diverse religious beliefs and personal preferences of its employees, the Firm reserves the sole and
          absolute discretion to determine the holidays applicable to individual employees or groups of employees.
        </p>
        <p className="mt-2">Accordingly:</p>
        <ul className="mt-1 list-disc pl-5 grid gap-1">
          {DISCRETION.map((d) => <li key={d}>{d}</li>)}
        </ul>
        <p className="mt-3 italic text-ink-muted">
          Nothing contained in this Policy shall limit the Firm&apos;s right to manage its operations or workforce in accordance with
          applicable law and legitimate business requirements.
        </p>
      </section>

      {adding && (
        <FormModal
          open
          title="Add Holiday"
          busy={busy}
          onClose={() => setAdding(false)}
          onSubmit={async (data) => {
            const ok = await run(
              () => addHrHoliday({ holidayDate: String(data.get("date")), label: String(data.get("label")), isOptional: data.get("optional") === "on" }),
              "Holiday added.",
            );
            if (ok) {
              setMonth(String(data.get("date")).slice(0, 7));
              setAdding(false);
            }
          }}
        >
          <label className={label}>Date<input type="date" name="date" required className={field} /></label>
          <label className={label}>Holiday name<input name="label" required maxLength={120} className={field} /></label>
          <label className="sm:col-span-2 flex items-center gap-2 text-[13.5px] text-ink-strong">
            <input type="checkbox" name="optional" className="size-4 accent-[#2C4EE2]" /> Optional holiday (not a day off for everyone)
          </label>
        </FormModal>
      )}
    </div>
  );
}
