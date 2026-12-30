import { RATING_SECTIONS, STAGES, mean, numbersFor, overall, readEvaluation, readManagement, sectionByKey, sectionScore, type Stage } from "./evaluation";
import { ymdOf } from "@/lib/dates";

export interface AnalyticsRow {
  stage: Stage;
  position: string | null;
  formData: Record<string, unknown>;
  formStatus: string;
  evaluation: unknown;
  management: unknown;
  createdAt: Date;
}

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null);
const countBy = (xs: Stage[]) => Object.fromEntries(STAGES.map((s) => [s, xs.filter((x) => x === s).length])) as Record<Stage, number>;

function group<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.entries()];
}

export function computeAnalytics(rows: AnalyticsRow[]) {
  const all = rows.map((r) => {
    const e = readEvaluation(r.evaluation);
    return { ...r, e, score: overall(e).score };
  });
  const interviewed = all.filter((r) => Object.keys(r.e.ratings).length > 0 || Object.keys(r.e.gates).length > 0);
  const stages = countBy(all.map((r) => r.stage));
  const decided = stages.hired + stages.rejected;
  const gut = mean(nums(all.map((r) => r.e.gut)));
  const scores = nums(all.map((r) => r.score));
  const avgScore = mean(scores);
  const items = (keys: { key: string; name: string }[]) =>
    keys
      .map((i) => {
        const xs = all.flatMap((r) => numbersFor(r.e.ratings, [i.key]));
        return { name: i.name, value: mean(xs), n: xs.length };
      })
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const durations = all.flatMap((r) => {
    const a = Date.parse(str(r.formData._startedAt));
    const b = Date.parse(str(r.formData._submittedAt));
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? [(b - a) / 86_400_000] : [];
  });
  return {
    total: all.length,
    interviews: interviewed.length,
    stages,
    hired: stages.hired,
    rejected: stages.rejected,
    decided,
    hireRate: pct(stages.hired, decided),
    rejectRate: pct(stages.rejected, decided),
    avgScore: avgScore === null ? null : Math.round(avgScore),
    avgGut: gut,
    inPipeline: stages.new + stages.shortlisted,
    offer: { joined: stages.hired, of: stages.hired + stages.shortlisted, pct: pct(stages.hired, stages.hired + stages.shortlisted) },
    trend: group(interviewed, (r) => ymdOf(new Date(r.e.interviewedAt ?? r.createdAt)).slice(0, 7))
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([month, rs]) => ({ month, count: rs.length, avg: mean(nums(rs.map((r) => r.score))) })),
    funnel: group(all, (r) => str(r.position) || "Unspecified")
      .map(([position, rs]) => ({ position, count: rs.length, stages: countBy(rs.map((r) => r.stage)), hirePct: pct(rs.filter((r) => r.stage === "hired").length, rs.length) ?? 0 }))
      .sort((a, b) => b.count - a.count),
    sections: RATING_SECTIONS.map((s) => ({ key: s.key, title: s.title, value: mean(nums(all.map((r) => sectionScore(r.e.ratings, s.key)))) })),
    technical: items(sectionByKey("I").items).filter((i) => i.n > 0),
    behavioural: items([...sectionByKey("C").items, ...sectionByKey("D").items]),
    interviewers: group(all.filter((r) => r.e.interviewedBy), (r) => r.e.interviewedBy)
      .map(([name, rs]) => ({ name, interviews: rs.length, scored: nums(rs.map((r) => r.score)).length, avg: mean(nums(rs.map((r) => r.score))) }))
      .sort((a, b) => b.interviews - a.interviews)
      .slice(0, 10),
    rejections: group(
      all.filter((r) => r.stage === "rejected"),
      (r) => readManagement(r.management).reason.trim() || r.e.overrideReason.trim() || str(r.e.narrative.reason),
    )
      .map(([reason, rs]) => ({ reason, count: rs.length }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    sources: group(all, (r) => str(r.formData.source))
      .map(([source, rs]) => ({ source, count: rs.length, hirePct: pct(rs.filter((r) => r.stage === "hired").length, rs.length) ?? 0 }))
      .sort((a, b) => b.count - a.count),
    completion: { days: mean(durations), forms: durations.length },
  };
}
