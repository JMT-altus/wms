export const CTC_COMPONENTS = [
  { key: "basic", label: "Basic Salary", pct: 40 },
  { key: "hra", label: "House Rent Allowance", pct: 10 },
  { key: "medical", label: "Medical Allowance", pct: 10 },
  { key: "conveyance", label: "Conveyance", pct: 20 },
  { key: "uniform", label: "Uniform Allowance", pct: 20 },
] as const;

/** Professional tax: ₹200 a month, ₹300 in February. */
export const PT_MONTHLY = 200;
export const PT_ANNUAL = 2500;

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Letter blanks worked out from the annual CTC and each component's share. */
export function ctcValues(annual: number, pct: Record<string, number>): Record<string, string> {
  const out: Record<string, string> = {};
  const total = CTC_COMPONENTS.reduce((s, c) => s + (pct[c.key] ?? c.pct), 0);
  for (const c of CTC_COMPONENTS) out[`${c.key}Pct`] = String(pct[c.key] ?? c.pct);
  if (!(annual > 0) || total !== 100) return out;
  for (const c of CTC_COMPONENTS) {
    const a = (annual * (pct[c.key] ?? c.pct)) / 100;
    out[`${c.key}Annual`] = inr(a);
    out[`${c.key}Monthly`] = inr(a / 12);
  }
  return {
    ...out,
    ctcAnnual: inr(annual),
    ctcMonthly: inr(annual / 12),
    ptMonthly: inr(PT_MONTHLY),
    ptAnnual: inr(PT_ANNUAL),
    netMonthly: inr(annual / 12 - PT_MONTHLY),
    netAnnual: inr(annual - PT_ANNUAL),
  };
}
