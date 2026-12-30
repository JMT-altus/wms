/** Appraisal and KPI arithmetic. Pure, so both the server and the scorecard use the same numbers. */
export const DIMENSIONS = [
  { key: "kpi", label: "KPI Incentives", weight: 20 },
  { key: "goals", label: "Monthly Goals", weight: 30 },
  { key: "culture", label: "Company Culture", weight: 15 },
  { key: "problem", label: "Problem Solving", weight: 10 },
  { key: "growth", label: "Growth Mindset", weight: 10 },
  { key: "training", label: "Attend Training", weight: 5 },
  { key: "skill", label: "Skill Upgrade", weight: 5 },
  { key: "team", label: "Team Player", weight: 5 },
] as const;

export type DimensionKey = (typeof DIMENSIONS)[number]["key"];
export const RATERS = ["self", "manager", "management"] as const;
export type Rater = (typeof RATERS)[number];
/** Percentages 0-100; a missing rater has not scored yet. */
export type Scores = Partial<Record<DimensionKey, Partial<Record<Rater, number>>>>;

export interface KpiLine {
  target: number;
  weight: number;
  actual: number | null;
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Achievement of one KPI, capped at 100%. Higher is better. */
export function kpiPercent(line: KpiLine): number {
  if (!(line.target > 0) || line.actual === null) return 0;
  return round1(clamp((line.actual / line.target) * 100));
}

/** Weighted achievement over a set of KPIs; 0 when there are none. */
export function kpiAttainment(lines: readonly KpiLine[]): number {
  const total = lines.reduce((s, l) => s + Math.max(0, l.weight), 0);
  if (total === 0) return 0;
  return round1(lines.reduce((s, l) => s + kpiPercent(l) * Math.max(0, l.weight), 0) / total);
}

/** Management is final: the total uses only its scores, plus the computed KPI dimension. */
export function dimensionPercent(key: DimensionKey, scores: Scores, kpi: number): number {
  return key === "kpi" ? clamp(kpi) : clamp(scores[key]?.management ?? 0);
}

export function overallScore(scores: Scores, kpi: number): number {
  return round1(DIMENSIONS.reduce((s, d) => s + (dimensionPercent(d.key, scores, kpi) * d.weight) / 100, 0));
}

export function unscored(scores: Scores): string[] {
  return DIMENSIONS.filter((d) => d.key !== "kpi" && scores[d.key]?.management === undefined).map((d) => d.label);
}

export function ratingBand(score: number): { label: string; tone: "red" | "amber" | "green" } {
  if (score < 50) return { label: "Needs focus", tone: "red" };
  if (score < 75) return { label: "On track", tone: "amber" };
  return { label: "Strong", tone: "green" };
}

export function quarterOf(ymd: string): { year: number; quarter: number } {
  return { year: Number(ymd.slice(0, 4)), quarter: Math.ceil(Number(ymd.slice(5, 7)) / 3) };
}
