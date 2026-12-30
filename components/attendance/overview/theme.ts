/**
 * The Attendance page's colour system.
 *
 * Chosen to sit inside the app's existing look — a navy shell around a light
 * workspace — rather than announce itself: a pale cool-gray ground, ONE white
 * surface per section, navy text, a single restrained teal accent, and muted
 * status colours that appear only where a status is actually being reported.
 *
 * Fixed hex, scoped to this page's components, so no other module is affected.
 * (The shared `--color-*` tokens are close but bluer and more saturated; the
 * values below are the ones management asked for.)
 */

import type { CSSProperties } from "react";

/* ── Ink and surfaces ────────────────────────────────────────────────────── */

/** Headings and values: deep navy. Secondary text: muted slate. */
export const NAVY = "#102C4C";
export const SLATE = "#62758A";

/**
 * The one accent: the approved WMS blue, so the Employees module matches WMS.
 * `ACCENT` is for icons, rules and focus rings; `ACCENT_TEXT` is the same hue
 * darkened so SMALL text in it still reads comfortably on white (AA), and
 * `ACCENT_SOFT` is its pale tint. (Good-news status green stays TONE.teal.)
 */
export const ACCENT = "#0076D9";
export const ACCENT_TEXT = "#0055A1";
export const ACCENT_SOFT = "#ECF4FE";

/** Separators: a quiet cool gray. `BORDER_SOFT` for lines inside a surface. */
export const BORDER = "#DCE5EF";
export const BORDER_SOFT = "#E8EFF5";

/**
 * The Sunday column's band: a light neutral grey that says "weekly off" without
 * looking disabled. Grey means weekly off and nothing else — absence stays red.
 */
export const WEEKLY_OFF_BAND = "#F0F3F7";

/** A row or cell under the pointer. */
export const HOVER = "#F5F8FC";

/** The page ground. */
export const PAGE_GROUND = "#F2F6FA";

/**
 * A section surface: white, one hairline, a shadow you have to look for.
 * Everything inside a section is separated by space and thin rules — not by
 * more boxes.
 */
export const CARD: CSSProperties = {
  background: "#FFFFFF",
  border: `1px solid ${BORDER}`,
  // One radius for every Employees section card, and a soft lift that separates the card from the page ground.
  borderRadius: 16,
  boxShadow: "0 1px 2px rgba(16, 44, 76, 0.04), 0 10px 26px -20px rgba(16, 44, 76, 0.22)",
};

/* ── Status tones ────────────────────────────────────────────────────────── */

export type Tone = "teal" | "coral" | "amber" | "blue" | "violet" | "slate" | "orange" | "rose" | "indigo";

export interface ToneColors {
  /** Text and icon colour — passes AA on white. */
  fg: string;
  /** A pale tint, for the rare cell or pill that needs one. */
  bg: string;
  /** The saturated colour for small dots. */
  solid: string;
}

export const TONE: Record<Tone, ToneColors> = {
  // "teal" is the status for good news (muted green) and the neutral accent.
  teal: { fg: "#1F7A55", bg: "#F0F8F4", solid: "#3A9D74" },
  // The negative colour: `solid` is the muted red; `fg` is a shade darker for text.
  coral: { fg: "#C2403A", bg: "#FCF2F0", solid: "#D94841" },
  amber: { fg: "#946308", bg: "#FEF8E8", solid: "#D9A21C" },
  blue: { fg: "#1263B1", bg: "#EFF6FC", solid: "#528ED4" },
  violet: { fg: "#6444B0", bg: "#F5F2FC", solid: "#8A6BD0" },
  slate: { fg: "#596675", bg: "#F2F5F9", solid: "#92A0B0" },
  orange: { fg: "#A9531A", bg: "#FEF4EC", solid: "#E58A47" },
  rose: { fg: "#A33A66", bg: "#FCF1F6", solid: "#D2679A" },
  // An HR-waived day (WV): distinct from every status colour above.
  indigo: { fg: "#2541B0", bg: "#E7F2FD", solid: "#3A5FDA" },
};
