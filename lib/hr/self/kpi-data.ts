import "server-only";
import { recordsOf } from "./data";

export interface Kpi {
  id: string;
  title: string;
  target: number;
  weight: number;
  actual: number | null;
}

/** Does not authorize: callers must. */
export async function kpisFor(employeeId: string, year: number, quarter: number): Promise<Kpi[]> {
  const rows = await recordsOf("kpi", employeeId);
  return rows
    .filter((r) => r.data.year === year && r.data.quarter === quarter)
    .map((r) => ({
      id: r.id,
      title: r.title,
      target: Number(r.data.target) || 0,
      weight: Number(r.data.weight) || 0,
      actual: typeof r.data.actual === "number" ? r.data.actual : null,
    }));
}
