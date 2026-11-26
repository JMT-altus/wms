/**
 * The rupee sign (U+20B9) as a vector outline, for PDFs drawn with pdfkit's built-in Helvetica, which can't encode it
 * (it printed as "¹"). Taken once from Roboto Regular — app/fonts/roboto-latin-ext.woff2, the font the web pages use for
 * "₹", SIL Open Font License 1.1 (app/fonts/OFL-Roboto.txt) — so a PDF needs no font file at runtime.
 *
 * Units: Roboto's 2048 per em, y up, the baseline at 0. Its height (1456) is Roboto's cap height, about Helvetica's.
 */
export const RUPEE_GLYPH = {
  unitsPerEm: 2048,
  advance: 1059,
  path:
    "M1017 1100L971 942L43 942L89 1100ZM601 0L72 618L71 742L315 742Q421 742 490.5 777.5Q560 813 595 874Q630 935 630 1011Q630 1096 597 1160.5Q564 1225 493.5 1261.5Q423 1298 309 1298L45 1298L92 1456L309 1456Q483 1456 596.5 1403.5Q710 1351 766 1251Q822 1151 822 1009Q822 887 775.5 790.5Q729 694 622.5 639Q516 584 336 584L828 12L828 0ZM1017 1456L971 1298L223 1298L269 1456Z",
} as const;
