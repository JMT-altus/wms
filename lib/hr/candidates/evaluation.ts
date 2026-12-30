/** The evaluation instrument and every bit of scoring arithmetic. Pure: used by the screens, the analytics and the tests. */

export type SectionKey = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K" | "L" | "M";

export interface Item {
  key: string;
  name: string;
  critical?: boolean;
}
export interface Section {
  key: SectionKey;
  title: string;
  kind: "gate" | "rating" | "toggle";
  hint: string;
  /** Points out of the overall score; rating sections only. */
  weight?: number;
  items: Item[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const items = (section: string, names: string[], critical = 0): Item[] =>
  names.map((name, i) => ({ key: `${section}.${slug(name)}`, name, ...(i < critical ? { critical: true } : {}) }));
const RATE = "Rate 0–10 (or 'Can't Say'). Notes can be dictated.";
const rating = (key: SectionKey, title: string, weight: number, names: string[], hint = RATE): Section => ({
  key, title, kind: "rating", weight, hint, items: items(key, names),
});

export const SECTIONS: Section[] = [
  {
    key: "A",
    title: "Eligibility / Non-Negotiables",
    kind: "gate",
    hint: "Answer Yes, No or N-A. A 'No' on a critical item flags the candidate unless an exception is recorded.",
    items: items("A", [
      "Company Policy Acceptance", "Travel Comfort", "6 Days Working", "10:30 – 7:30 Timing", "6 Months Probation",
      "15 Days Training", "No WFH", "Attendance Policy", "CTC Structure (No PF / Insurance)", "Late Sitting",
      "Sunday Working (Occasional)", "7 Days Leave", "Small Firm Comfort", "Salary on 10th", "No Non-Veg", "Policies to Sign",
    ], 9),
  },
  rating("B", "Communication", 10, ["Ability to Listen", "Ability to Retain", "Articulation", "Ability to Explain", "Verbal English", "Written English", "Reserved vs Outspoken (Mindha)", "Under vs Over Communication"]),
  rating("C", "Professional Presence", 5, ["Grooming", "Personal Hygiene", "Confidence while Speaking", "Lost vs Presence of Mind", "Customer Facing Ability"], "Rate 0–10 each."),
  rating("D", "Character Fit", 10, ["Honesty", "Integrity", "Family Values", "Manners", "Humility", "Positive Attitude", "Loyalty", "Long-term Player", "Not Opportunistic", "Self Centered vs Selfless"]),
  rating("E", "Culture Fit", 15, ["Customer Centric", "Company Centric", "Team Centric", "Ownership", "Responsibility", "Knowledge Sharing", "Stubborn vs Flexibility", "JMT Value & Culture Fit"]),
  rating("F", "Thinking, Learning Agility & Mindset", 12, ["Common Sense", "Ability to Think", "Grasping", "Presence of Mind", "Hunger to Learn", "Growth Mindset", "Passion", "Sensitive to Feedback", "Maturity", "Self Confidence", "Self Esteem", "Intuition"]),
  rating("G", "Execution Capability", 10, ["Problem Solving", "Solution to Problem or Problem to Solution", "Problem Solving Ability", "Out of the Box Ideas", "Strategic Thinking", "Ability to Execute", "Common Sense", "Work Speed", "Ownership", "Work Independently", "Takes Initiative", "Temperament", "Ability to Work Under Pressure", "Handles Rejection", "Ability to take Feedback"]),
  rating("H", "Ability to Get Things Done", 8, ["Ability to Convince", "Get Work Done from External People", "Get Work Done from Peers", "Get Work Done from Managers", "Get Work Done from Subordinates", "Ability to Delegate"]),
  rating("I", "Technical Skills", 10, ["Typing Speed", "Google Drive", "Google Sheets", "Basic Excel", "Advanced Excel", "Power Point", "Chat GPT", "Claude", "Canva", "Video Editing", "Digital Marketing", "Drafting Skills"], "Proficiency 0–10 and whether you practically tested it."),
  rating("J", "Experience & Career Fit", 5, ["Relevant Experience", "Career Stability", "Long-Term Potential", "Salary Expectations", "Fixed Salary vs Incentive Preference", "Manager Material"]),
  rating("K", "X-Factor", 4, ["X-Factor"], "The intangible edge — rate 0–10."),
  { key: "L", title: "Responsibility to Sell?", kind: "toggle", hint: "Does this role carry a sales responsibility? If 'No', the Sales Competency section (M) is skipped.", items: [] },
  rating("M", "Sales Competency", 11, ["Prospecting", "Product Understanding", "Objection Handling", "Negotiation", "Closing Ability", "Target Orientation", "Follow-up Discipline", "Relationship Building"]),
];

export const RATING_SECTIONS = SECTIONS.filter((s) => s.kind === "rating");
export const sectionByKey = (k: SectionKey) => SECTIONS.find((s) => s.key === k)!;

export const RECOMMENDATIONS = ["Strong Hire", "Hire", "Hire with Concerns", "Hold", "Reject"] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];
export const STAGES = ["new", "shortlisted", "hired", "rejected"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { new: "New", shortlisted: "Shortlisted", hired: "Hired", rejected: "Rejected" };

export function stageFor(r: Recommendation): Stage {
  return r === "Reject" ? "rejected" : r === "Strong Hire" || r === "Hire" ? "hired" : "shortlisted";
}

export const INSIGHT_TEXT_FIELDS = [
  ["summary", "Summary"], ["behavioural", "Behavioural Read"], ["technical", "Technical Read"], ["learning", "Learning Potential"],
  ["leadership", "Leadership Potential"], ["culture", "Culture Match"], ["roleSuitability", "Role Suitability"],
  ["recommendedFunction", "Recommended Function"], ["salaryRange", "Salary Range (indicative — set against the CTC workbench)"], ["nextRound", "Next Round"],
] as const;
export const INSIGHT_LIST_FIELDS = [
  ["strengths", "Strengths"], ["concerns", "Concerns"], ["training", "Training Suggestions"], ["questions", "Next-Round Questions"], ["risks", "Risk Factors"],
] as const;
export const NARRATIVE_FIELDS = [
  ["reason", "Recommendation Reason"], ["strengths", "Strengths"], ["risks", "Risk Areas"], ["concerns", "Concerns"], ["clarity", "Lack of Clarity"],
] as const;

export interface Insights {
  generatedAt: string;
  [key: string]: string;
}

/** What the evaluator fills in; this is what autosave sends. */
export interface EvaluationDraft {
  gates: Record<string, "yes" | "no" | "na">;
  exceptions: string;
  notes: Record<string, string>;
  /** 0–10 in halves, or "cs" for Can't Say. */
  ratings: Record<string, number | "cs">;
  confidence: Record<string, number>;
  tested: Record<string, "yes" | "no">;
  sales: "" | "yes" | "no";
  interviewedBy: string;
  gut: number | null;
  insights: Insights | null;
  narrative: Record<string, string>;
}
export interface OverrideEntry { from: string; to: string; at: string; by: string; reason: string }
export interface Evaluation extends EvaluationDraft {
  recommendation: Recommendation | null;
  overrideReason: string;
  history: OverrideEntry[];
  interviewedAt: string | null;
}

const obj = <T,>(v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {});

export function readEvaluation(raw: unknown): Evaluation {
  const r = obj<unknown>(raw) as Partial<Evaluation>;
  return {
    gates: obj(r.gates), exceptions: r.exceptions ?? "", notes: obj(r.notes), ratings: obj(r.ratings),
    confidence: obj(r.confidence), tested: obj(r.tested), sales: r.sales ?? "", interviewedBy: r.interviewedBy ?? "",
    gut: typeof r.gut === "number" ? r.gut : null, insights: r.insights ?? null, narrative: obj(r.narrative),
    recommendation: r.recommendation ?? null, overrideReason: r.overrideReason ?? "",
    history: Array.isArray(r.history) ? r.history : [], interviewedAt: r.interviewedAt ?? null,
  };
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const round1 = (n: number) => Math.round(n * 10) / 10;
/** Green high, amber mid, red low, grey unrated. */
export const toneOf = (n: number | null) => (n === null ? "#93A4B8" : n >= 7 ? "#00617E" : n >= 5 ? "#0092D2" : "#2A53B2");
export const show10 = (n: number | null) => (n === null ? "—" : String(round1(n)));

type Ratings = Record<string, number | "cs">;
export const numbersFor = (ratings: Ratings, keys: string[]) =>
  keys.map((k) => ratings[k]).filter((v): v is number => typeof v === "number");
export const sectionScore = (ratings: Ratings, key: SectionKey) => mean(numbersFor(ratings, sectionByKey(key).items.map((i) => i.key)));
export const applicable = (sales: string) => RATING_SECTIONS.filter((s) => s.key !== "M" || sales === "yes");

/**
 * Overall score out of 100. Sections that are unrated or not applicable are left out and the weights of the rest
 * are scaled back up, so a half-filled sheet reads on the same 0–100 scale.
 */
export function weightedScore(scores: Partial<Record<SectionKey, number | null>>, sales: string) {
  let sum = 0;
  let weight = 0;
  let rated = 0;
  const list = applicable(sales);
  for (const s of list) {
    const v = scores[s.key];
    if (v === null || v === undefined) continue;
    sum += v * s.weight!;
    weight += s.weight!;
    rated++;
  }
  return { score: weight ? Math.round((sum / weight) * 10) : null, rated, of: list.length };
}

export const sectionScores = (ratings: Ratings) =>
  Object.fromEntries(RATING_SECTIONS.map((s) => [s.key, sectionScore(ratings, s.key)])) as Partial<Record<SectionKey, number | null>>;

export const overall = (e: Pick<EvaluationDraft, "ratings" | "sales">) => weightedScore(sectionScores(e.ratings), e.sales);

export function gateSummary(e: Pick<EvaluationDraft, "gates" | "exceptions">) {
  const a = sectionByKey("A").items;
  const failed = a.filter((i) => e.gates[i.key] === "no");
  const critical = failed.filter((i) => i.critical);
  const excepted = critical.length > 0 && e.exceptions.trim() !== "";
  return { answered: a.filter((i) => e.gates[i.key]).length, total: a.length, failed, critical, excepted, flagged: critical.length > 0 && !excepted };
}

export function sectionProgress(e: EvaluationDraft, s: Section) {
  if (s.kind === "gate") return { done: s.items.filter((i) => e.gates[i.key]).length, total: s.items.length };
  if (s.kind === "toggle") return { done: e.sales ? 1 : 0, total: 1 };
  return { done: s.items.filter((i) => e.ratings[i.key] !== undefined).length, total: s.items.length };
}

export const ratingWord = (n: number | null) => (n === null ? "—" : n >= 8.5 ? "Excellent" : n >= 7 ? "Strong" : n >= 5 ? "Fair" : "Weak");

export function suggestion(e: Pick<EvaluationDraft, "ratings" | "sales" | "gates" | "exceptions">): Recommendation | null {
  if (gateSummary(e).flagged) return "Reject";
  const { score } = overall(e);
  if (score === null) return null;
  return score >= 80 ? "Strong Hire" : score >= 70 ? "Hire" : score >= 60 ? "Hire with Concerns" : score >= 45 ? "Hold" : "Reject";
}

const DIGITAL = ["Typing Speed", "Google Drive", "Google Sheets", "Basic Excel", "Advanced Excel", "Power Point"].map((n) => `I.${slug(n)}`);
const AI = ["I.chat-gpt", "I.claude"];
const OWNERSHIP = ["E.ownership", "E.responsibility", "G.ownership"];

export function composites(e: Pick<EvaluationDraft, "ratings" | "sales">) {
  const r = e.ratings;
  const sec = (k: SectionKey) => sectionScore(r, k);
  const keysOf = (k: SectionKey) => sectionByKey(k).items.map((i) => i.key);
  const character = numbersFor(r, [...keysOf("C"), ...keysOf("D")]);
  const total = overall(e).score;
  const share = (f: (n: number) => boolean) => (character.length ? Math.round((character.filter(f).length / character.length) * 100) : null);
  return {
    tiles: [
      ["Behavioural", mean(character)], ["Communication", sec("B")], ["Technical", sec("I")],
      ["Leadership", sec("H")], ["Learning", sec("F")], ["Culture Fit", sec("E")],
    ] as [string, number | null][],
    character: { average: mean(character), strength: share((n) => n >= 7), weakness: share((n) => n <= 4) },
    drivers: [
      ["Leadership", sec("H")], ["Execution", sec("G")], ["Learning", sec("F")], ["Communication", sec("B")],
      ["Ownership", mean(numbersFor(r, OWNERSHIP))], ["Overall", total === null ? null : total / 10],
    ] as [string, number | null][],
    technical: [["Technical", sec("I")], ["Digital Literacy", mean(numbersFor(r, DIGITAL))], ["AI Readiness", mean(numbersFor(r, AI))]] as [string, number | null][],
    customer: mean(numbersFor(r, ["C.customer-facing-ability", "E.customer-centric"])),
    sales: e.sales === "yes" ? sec("M") : null,
  };
}

export interface Management {
  ratings: Record<string, number>;
  recommendation: Recommendation | "";
  reason: string;
  notes: string;
  savedAt: string | null;
  savedBy: string;
}

/** Management rates whole sections, 0–10. */
export function readManagement(raw: unknown): Management {
  const r = obj<unknown>(raw) as Partial<Management>;
  return { ratings: obj(r.ratings), recommendation: r.recommendation ?? "", reason: r.reason ?? "", notes: r.notes ?? "", savedAt: r.savedAt ?? null, savedBy: r.savedBy ?? "" };
}
