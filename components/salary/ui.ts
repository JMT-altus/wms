import type { CSSProperties } from "react";

/**
 * The salary pages' (My Salary, Salary, Employee Salary Report) share of the
 * WMS navy and blue on warm neutrals: navy text, warm hairlines and
 * header fills, WMS blue for focus, links and the primary action, one card
 * surface. Presentation only — fixed values scoped to the salary components,
 * so the Attendance page's own theme (`attendance/overview/theme`) is untouched.
 */

/** Headings and values. */
export const NAVY = "#012143";
/** Body text inside tables. */
export const INK = "#314155";
/** Labels and secondary text. */
export const SLATE = "#576C84";
/** Placeholders, dashes, "nothing here". */
export const FAINT = "#93A4B8";

/** A card's outline; `BORDER_SOFT` for lines inside a card. */
export const BORDER = "#E1E6EB";
export const BORDER_SOFT = "#E9EFF5";
/** Table headers and inset rows. */
export const HEAD_BG = "#F5F8FC";

export const BLUE = "#0076D9";
export const BLUE_TEXT = "#0055A1";
export const BLUE_SOFT = "#ECF4FE";
export const BLUE_LINE = "#C3DBF9";

/** The warm companions to the blue: the headline cards' medallion and wash. */
export const WARM = "#0CB0FB";
export const WARM_GRADIENT = "linear-gradient(135deg, #70C8FF, #5D8DF8)";

/** The salary pages' ground: warm ivory with a faint amber and blue wash at the top corners. */
export const SALARY_GROUND =
  "radial-gradient(900px 320px at 100% 0%, rgba(0, 118, 217, 0.07), transparent 70%), radial-gradient(760px 300px at 0% 0%, rgba(66, 187, 255, 0.09), transparent 70%), #F3F6FA";

/** One card surface for every salary section. */
export const SURFACE: CSSProperties = {
  background: "#FFFFFF",
  border: `1px solid ${BORDER}`,
  borderRadius: 12,
  boxShadow: "0 1px 2px rgba(26, 55, 72, 0.05), 0 16px 32px -24px rgba(26, 55, 72, 0.35)",
};

/** The body of a headline card (Net pay, Net payable): amber fading through white to the WMS blue tint. */
export const HERO_WASH: CSSProperties = {
  background: "linear-gradient(115deg, #EFF7FF 0%, #FFFFFF 44%, #ECF4FE 100%)",
};
/** The headline amount: scales with the viewport so a long figure never overflows a phone. */
export const HERO_AMOUNT = "text-[clamp(26px,7vw,38px)] font-bold leading-none tabular-nums tracking-[-0.02em] [overflow-wrap:anywhere]";
/** The round icon beside the headline amount. */
export const HERO_MEDALLION = "grid size-12 shrink-0 place-items-center rounded-2xl text-white shadow-[0_10px_20px_-10px_rgba(93,141,248,0.75)] max-sm:size-10";

/** A section's title bar: 14px navy title on the left, controls on the right, a hairline below. */
export const SECTION_HEAD = "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[#E5EBF2] bg-gradient-to-r from-[#F6FBFF] via-white to-white px-4 py-3";
export const SECTION_TITLE = "flex items-center gap-2 text-[14px] font-semibold text-[#012143]";

/** The white secondary button (36px). */
export const BTN =
  "inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[13px] font-semibold transition-colors hover:bg-[#F3F6FB] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#0076D9]/20";
/** A small table button (28px). */
export const BTN_SM =
  "inline-flex h-7 items-center justify-center gap-1 rounded-md bg-white px-2 text-[12px] font-semibold transition-colors hover:bg-[#F3F6FB] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#0076D9]/20";
/** Selects and inputs in a toolbar (32px). */
export const CONTROL =
  "h-8 rounded-lg border border-[#D7DFE7] bg-white px-2.5 text-[13px] font-medium text-[#012143] transition-[border-color,box-shadow] hover:border-[#C0CAD5] focus:border-[#0076D9] focus:outline-none focus:ring-[3px] focus:ring-[#0076D9]/15";

/** WMS table cells: header and body. */
export const TH = "whitespace-nowrap px-3 py-2 text-left text-[12px] font-semibold text-[#314155]";
export const TD = "px-3 py-2";
