import * as React from "react";
import {
  Archive, Award, BookOpen, CalendarCheck, CalendarDays, CalendarRange, ContactRound, FileSignature, FolderKanban, GraduationCap, IndianRupee,
  LayoutDashboard, ListTodo, LogOut, Mail, MessageSquare, ScrollText, Target, Upload, UserCheck, Users, type LucideIcon,
} from "lucide-react";

/** One colour family per area of HR and Salary, so a page is recognisable before its title is read. */
const TONES = {
  magenta: { from: "#5982FF", to: "#2C4EE2", wash: "#E3F1FF", ink: "#2441BA" },
  violet: { from: "#638AF6", to: "#2E4FCE", wash: "#E1EFFE", ink: "#2542BB" },
  blue: { from: "#509DF3", to: "#0068C2", wash: "#E5F1FE", ink: "#0055A1" },
  teal: { from: "#4AB9F1", to: "#2D83AC", wash: "#E7F3FF", ink: "#246586" },
  amber: { from: "#70C8FF", to: "#009FE4", wash: "#E4F4FF", ink: "#006693" },
  rose: { from: "#73A0FF", to: "#3B6CDE", wash: "#E1EFFD", ink: "#2A53B6" },
} as const;
type ToneName = keyof typeof TONES;

/** First match wins, so the more specific words come first. Read from the page's eyebrow and title. */
const THEMES: [RegExp, LucideIcon, ToneName][] = [
  [/template/i, ScrollText, "violet"],
  [/attendance.*(dashboard|report)/i, CalendarRange, "blue"],
  [/correction/i, CalendarCheck, "blue"],
  [/attendance|upload/i, Upload, "blue"],
  [/salary slip|statement/i, ScrollText, "amber"],
  [/salary|payroll/i, IndianRupee, "amber"],
  [/help ?desk|request|ticket/i, MessageSquare, "rose"],
  [/polic/i, ScrollText, "violet"],
  [/declaration/i, FileSignature, "violet"],
  [/induction/i, GraduationCap, "teal"],
  [/onboarding/i, UserCheck, "teal"],
  [/exit|relieving|handover/i, LogOut, "rose"],
  [/appraisal|performance/i, Award, "amber"],
  [/kpi/i, Target, "teal"],
  [/dashboard/i, LayoutDashboard, "magenta"],
  [/directory/i, Users, "teal"],
  [/holiday/i, CalendarDays, "amber"],
  [/address/i, BookOpen, "blue"],
  [/asset/i, FolderKanban, "violet"],
  [/backup/i, Archive, "teal"],
  [/filled|forms/i, ListTodo, "blue"],
  [/candidate|interview|assessment|hiring|selected|rejected/i, Users, "violet"],
  [/record/i, ContactRound, "magenta"],
  [/letter|appointment|employment/i, Mail, "magenta"],
];

export function themeFor(text: string): { icon: LucideIcon; tone: (typeof TONES)[ToneName] } {
  const hit = THEMES.find(([re]) => re.test(text));
  return { icon: hit?.[1] ?? Users, tone: TONES[hit?.[2] ?? "magenta"] };
}

/** The title block at the top of every HR and Salary page: a tinted banner with the area's icon, and the page's actions. */
export function PageBanner({
  eyebrow,
  title,
  themeKey,
  subtitle,
  actions,
  back,
  headingId,
  testId,
}: {
  eyebrow: string;
  title: React.ReactNode;
  /** Words the colour and icon are chosen from; defaults to the eyebrow and title. */
  themeKey?: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: React.ReactNode;
  headingId?: string;
  testId?: string;
}) {
  const { icon: Icon, tone } = themeFor(themeKey ?? `${eyebrow} ${typeof title === "string" ? title : ""}`);
  return (
    <section
      aria-labelledby={headingId}
      data-testid={testId}
      className="sparkle-field relative isolate overflow-hidden rounded-2xl border border-[#DFE6EF] shadow-[0_1px_2px_rgba(26,55,72,0.04),0_22px_40px_-32px_rgba(26,55,72,0.45)] print:hidden"
      style={{ background: `linear-gradient(115deg, ${tone.wash} 0%, #FFFFFF 46%, #FFFFFF 68%, #F2F9FF 100%)` }}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${tone.from}, ${tone.to} 45%, #70C8FF)` }} />
      {/* Decoration only: two soft discs and an oversized outline of the area's icon. */}
      <span aria-hidden className="pointer-events-none absolute -right-10 -top-16 -z-10 size-52 rounded-full opacity-[0.12]" style={{ background: tone.from }} />
      <span aria-hidden className="pointer-events-none absolute -bottom-20 right-28 -z-10 size-40 rounded-full bg-[#70C8FF] opacity-[0.10]" />
      <Icon aria-hidden size={64} strokeWidth={1} className="pointer-events-none absolute -bottom-7 right-6 -z-10 opacity-[0.09] max-md:hidden" style={{ color: tone.to }} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-1.5 sm:px-4">
        <div className="flex min-w-0 flex-1 basis-[320px] items-center gap-3">
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-xl text-white"
            style={{ background: `linear-gradient(135deg, ${tone.from}, ${tone.to})`, boxShadow: `0 14px 24px -14px ${tone.to}, inset 0 1px 0 rgba(255,255,255,0.35)` }}
          >
            <Icon size={16} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            {back}
            <p className="text-[9.5px] font-bold uppercase tracking-[0.16em]" style={{ color: tone.ink }}>
              {eyebrow}
            </p>
            <h1 id={headingId} className="text-ink-strong !text-[17px] !leading-tight [overflow-wrap:anywhere]">
              {title}
            </h1>
            {subtitle && <p title={typeof subtitle === "string" ? subtitle : undefined} className="text-[12px] leading-tight text-ink-muted">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">{actions}</div>}
      </div>
    </section>
  );
}
