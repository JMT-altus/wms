/**
 * Class strings shared by HR screens: a warm ivory ground, white cards with a soft warm lift, the HR magenta as the
 * one brand accent, and a small family of status tones. Buttons using `btnPrimary` also set style={{ background: HR_GRADIENT }}.
 */
export const HR_LINE = "#E1E6EB";
export const HR_GRADIENT = "linear-gradient(135deg, #5982FF, #2C4EE2)";
/** The page ground: warm ivory with a faint magenta and amber wash at the top corners. */
export const HR_GROUND =
  "radial-gradient(900px 320px at 100% 0%, rgba(89, 130, 255, 0.07), transparent 70%), radial-gradient(760px 300px at 0% 0%, rgba(66, 187, 255, 0.08), transparent 70%), #F3F6FB";

const focusRing = "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25";

export const card =
  "rounded-2xl bg-white border border-[#DFE6EF] shadow-[0_1px_2px_rgba(26,55,72,0.05),0_8px_16px_-12px_rgba(26,55,72,0.12),0_24px_40px_-32px_rgba(26,55,72,0.35)] print:shadow-none";
/** Add to a `card` that is a link or button: it lifts and warms under the pointer. */
export const cardHover =
  "transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-[#CDD7E3] hover:shadow-[0_2px_4px_rgba(26,55,72,0.05),0_20px_36px_-22px_rgba(26,55,72,0.34)] " + focusRing;
export const field =
  "mt-1 w-full min-w-0 rounded-lg border border-[#D2D9E2] bg-white py-1.5 px-3 max-md:py-2 text-[13.5px] text-ink-strong placeholder:text-[#8D969E] transition-[border-color,box-shadow] hover:border-[#BAC4CF] focus:border-[#3B64FF] focus:outline-none focus:ring-[3px] focus:ring-[#5982FF]/15 disabled:bg-[#F1F4F9] disabled:text-ink-muted";
export const label = "text-[13px] font-medium text-ink-soft";
export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-9 text-[13px] font-semibold text-white whitespace-nowrap shadow-[0_1px_0_rgba(255,255,255,0.25)_inset,0_8px_18px_-10px_rgba(44,78,226,0.7)] transition-[filter,transform,box-shadow] hover:brightness-110 hover:-translate-y-px hover:shadow-[0_1px_0_rgba(255,255,255,0.25)_inset,0_14px_24px_-12px_rgba(44,78,226,0.75)] active:translate-y-0 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2C4EE2]";
export const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-9 text-[13px] font-semibold text-ink-strong whitespace-nowrap border border-[#E1E6EB] bg-white shadow-[0_1px_2px_rgba(26,55,72,0.05)] transition-colors hover:bg-[#EEF2F6] hover:border-[#CDD7E3] active:bg-[#E3EAF0] disabled:opacity-50 disabled:pointer-events-none " + focusRing;
export const btnIcon =
  "inline-grid place-items-center w-8 h-8 shrink-0 rounded-lg border border-[#E1E6EB] bg-white text-ink-soft transition-colors hover:bg-[#EEF2F6] hover:text-ink-strong " + focusRing;
export const th =
  "text-left text-[10.5px] uppercase tracking-[0.12em] text-[#5D666F] font-bold px-3 py-2 whitespace-nowrap bg-gradient-to-b from-[#F8FCFF] to-[#EEF4FB] border-b border-[#DFE6EF] first:rounded-tl-2xl last:rounded-tr-2xl";
export const td = "px-3 py-1.5 text-[13.5px] text-ink-strong border-t border-[#E1E6EB] align-middle";
export const badge = "inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap";
export const badgeTone = {
  green: "bg-[#E9F3FF] text-[#00617E]",
  amber: "bg-[#E9F3FF] text-[#006693]",
  red: "bg-[#E1EEFB] text-[#2A53B2]",
  blue: "bg-[#E6EFFA] text-[#0055A1]",
  grey: "bg-[#EDF1F4] text-[#596471]",
} as const;

/** Accent tones for tiles and icon chips: `bg` a pale tint, `fg` text and icon (AA on the tint), `solid` the saturated colour. */
export const hrTone = {
  magenta: { bg: "#E3F1FF", fg: "#2441BA", solid: "#3B64FF" },
  amber: { bg: "#EBF5FF", fg: "#006693", solid: "#0CB0FB" },
  coral: { bg: "#E5F0FD", fg: "#335AB5", solid: "#5D8DF8" },
  teal: { bg: "#E8F3FF", fg: "#246586", solid: "#369ACA" },
  blue: { bg: "#E6EFFA", fg: "#0055A1", solid: "#107FE4" },
  violet: { bg: "#E1EFFE", fg: "#2542BB", solid: "#446BE6" },
  green: { bg: "#E9F3FF", fg: "#00617E", solid: "#009CC8" },
  rose: { bg: "#E2F0FE", fg: "#2A53B6", solid: "#4C80F6" },
} as const;
export type HrTone = keyof typeof hrTone;
