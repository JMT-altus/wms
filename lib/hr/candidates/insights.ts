import { RATING_SECTIONS, composites, gateSummary, overall, round1, sectionScore, suggestion, type EvaluationDraft, type Insights, type SectionKey } from "./evaluation";

export interface InsightContext {
  position: string;
  functionName: string;
  /** Current total salary as the candidate typed it. */
  currentSalary: string;
  now: string;
}

const level = (n: number) => (n >= 7 ? "strong" : n >= 5 ? "fair" : "weak");
const line = (name: string, n: number | null) => (n === null ? `${name}: not rated yet.` : `${name} is ${level(n)} at ${round1(n)}/10.`);

/** A deterministic, rule-based read of the ratings. No model is called: the screen labels it "Heuristic". */
export function heuristicInsights(e: EvaluationDraft, ctx: InsightContext): Insights {
  const role = ctx.position || "the role";
  const { score } = overall(e);
  const scored = RATING_SECTIONS.map((s) => ({ key: s.key as SectionKey, title: s.title, n: sectionScore(e.ratings, s.key) }))
    .filter((s): s is { key: SectionKey; title: string; n: number } => s.n !== null && (s.key !== "M" || e.sales === "yes"))
    .sort((a, b) => b.n - a.n);
  const strengths = scored.filter((s) => s.n >= 7);
  const concerns = scored.filter((s) => s.n < 5);
  const weakest = [...scored].reverse().slice(0, 3);
  const gate = gateSummary(e);
  const c = composites(e);
  const tile = (name: string) => c.tiles.find(([n]) => n === name)![1];
  const salary = Number(ctx.currentSalary.replace(/[^0-9.]/g, "")) || 0;
  const rec = suggestion(e);
  const risks = [
    ...gate.critical.map((i) => `Critical non-negotiable declined: ${i.name}${gate.excepted ? " (exception recorded)" : ""}.`),
    ...concerns.filter((s) => s.key === "H").map((s) => `Low leadership (${round1(s.n)}/10) may hamper on-the-job performance.`),
    ...concerns.filter((s) => s.key !== "H").map((s) => `${s.title} is weak (${round1(s.n)}/10).`),
  ];
  return {
    generatedAt: ctx.now,
    summary: score === null
      ? `${role}: no sections rated yet.`
      : `${role}: weighted interview score ${score}/100 with ${strengths.length} clear strength(s) and ${concerns.length} concern(s).`,
    behavioural: line("Behaviour and temperament", tile("Behavioural")),
    technical: line("Technical proficiency", tile("Technical")),
    learning: line("Learning agility", tile("Learning")),
    leadership: line("Ability to get things done", tile("Leadership")),
    culture: line("Culture fit", tile("Culture Fit")),
    roleSuitability: score === null ? "Rate the sections to judge suitability."
      : gate.flagged ? `Not suitable for ${role} until the critical non-negotiables are resolved.`
      : score >= 70 ? `Suitable for ${role} (${score}/100).`
      : score >= 45 ? `Borderline for ${role} (${score}/100) — a second round is advisable.`
      : `Not yet suitable for ${role} (${score}/100).`,
    recommendedFunction: ctx.functionName || "Not stated on the interview form.",
    salaryRange: salary ? `${Math.round(salary).toLocaleString("en-IN")} – ${Math.round(salary * 1.2).toLocaleString("en-IN")} (current pay to +20%)` : "No current salary on file.",
    nextRound: weakest.length ? `Focus the next round on ${weakest.map((s) => s.title).join(", ")}.` : "Complete the ratings first.",
    strengths: strengths.map((s) => `${s.title} is strong (${round1(s.n)}/10).`).join("\n"),
    concerns: concerns.map((s) => `${s.title} is weak (${round1(s.n)}/10).`).join("\n"),
    training: scored.filter((s) => s.n < 7).map((s) => `Coaching on ${s.title}.`).join("\n"),
    questions: weakest.map((s) => `Probe ${s.title} with a concrete scenario (scored ${round1(s.n)}/10).`).join("\n"),
    risks: [...risks, ...(rec === "Reject" ? ["Suggested recommendation is Reject."] : [])].join("\n"),
  };
}
