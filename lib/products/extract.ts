/**
 * Technical attributes read out of a Tally item name.
 *
 * Conservative on purpose: a value is returned only when the name states it
 * unambiguously. Two candidates, a dual-speed rating or an unexplained
 * abbreviation leave the field blank for a person to fill in.
 */

/** Maker names written in full. Abbreviations are NOT expanded — see REVIEW_TOKENS. */
const BRANDS: [RegExp, string][] = [
  [/\bABB\b/i, "ABB"],
  [/\bSIEMENS\b/i, "Siemens"],
  // "STAR DELTA" is a wiring method, not the maker.
  [/(?<!STAR[\s-]{0,3})\bDELTA\b/i, "Delta"],
  [/\bDANFOSS\b/i, "Danfoss"],
  [/\bINVT\b/i, "INVT"],
  [/\bNIDEC\b/i, "Nidec"],
  [/\bPANASONIC\b/i, "Panasonic"],
  [/\bKIRLOSKAR\b/i, "Kirloskar"],
  [/\bELECON\b/i, "Elecon"],
  [/\bGREAVES\b/i, "Greaves"],
  [/\bPUJOL\b/i, "Pujol"],
  [/\bLAWKIM\b/i, "Lawkim"],
  [/\bMARATHON\b/i, "Marathon"],
];

/** Likely maker codes a person has to confirm. Counted in the import report, never written. */
export const REVIEW_TOKENS = ["HM", "ROTO", "BON", "CG", "NB", "SCH", "HT", "BBL", "HAV", "GATEEJ", "GPTEC"];

const MOTOR_GROUP = /^(EM IE|EM FLP|EM NSTD|EM Single|EM Others|SYNCHRONOUS|GM-GEAR MOTOR)/i;

export interface Extracted {
  brand: string | null;
  hp: string | null;
  powerRating: string | null;
  flangeType: "with_flange" | "without_flange" | null;
  attributes: Record<string, string>;
}

/** The one distinct value a global pattern finds, or null when there are none or several. */
function only(name: string, re: RegExp): string | null {
  const found = new Set([...name.matchAll(re)].map((m) => m[1]!));
  return found.size === 1 ? [...found][0]! : null;
}

export function extractFromName(name: string, group: string | null): Extracted {
  const isMotor = MOTOR_GROUP.test(group ?? "");
  const brands = BRANDS.filter(([re]) => re.test(name)).map(([, b]) => b);
  const attributes: Record<string, string> = {};

  let hp = only(name, /(?<![\d./-])(\d+(?:\.\d+)?)\s*HP\b/gi);
  let poles: string | null = null;
  if (isMotor) {
    // The motor convention "10.00F4" / "40.00P4" = horsepower, then poles.
    // A dual rating ("7.50/12.50P8/4") is excluded by the look-behind.
    const m = [...name.matchAll(/(?<![\d./])(\d{1,3}\.\d{2,3})\s?[PF](2|4|6|8|10|12)(?![\d/])/gi)];
    if (m.length === 1) {
      hp ??= m[0]![1]!;
      poles = m[0]![2]!;
    }
    const frame = only(name, /\bFR[-\s]?(\d{2,3}[SML]?)\b/gi);
    if (frame) attributes.frame = frame;
  }
  if (hp !== null && !(Number(hp) > 0 && Number(hp) < 10000)) hp = null;
  if (poles) attributes.poles = poles;

  const kw = only(name, /(?<![\d./-])(\d+(?:\.\d+)?)\s*KW\b/gi);
  const watts = only(name, /(?<![\d./-])(\d+(?:\.\d+)?)\s*W\b/g);
  const powerRating = kw && !watts ? `${kw} kW` : watts && !kw ? `${watts} W` : null;

  // Flange is read for motors only: on a gear box "63B5" describes the input motor flange.
  let flangeType: Extracted["flangeType"] = null;
  if (isMotor) {
    if (/\bB[-\s]?(5|14)\b|\bFCF\b/i.test(name)) flangeType = "with_flange";
    else if (/\bB[-\s]?3\b/i.test(name)) flangeType = "without_flange";
  }

  const ratio = only(name, /(?<![\d.])(\d+(?:\.\d+)?\s?:\s?1)(?!\d)/g);
  if (ratio) attributes.ratio = ratio.replace(/\s/g, "");

  return { brand: brands.length === 1 ? brands[0]! : null, hp, powerRating, flangeType, attributes };
}
