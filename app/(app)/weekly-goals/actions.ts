"use server";

import * as XLSX from "xlsx";
import { eq } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { db } from "@/lib/db";
import { weeklyGoals, employees } from "@/db/schema";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { requireUser, requireAdmin } from "@/lib/auth/current";
import { rateLimitOrError } from "@/lib/rate-limit";
import { mondayOf } from "@/lib/weekly-goals/week";
import { type TaskPriority } from "@/db/enums";
import type {
  CreateWeeklyGoalInput,
  EditWeeklyGoalInput,
  SetPctDoneInput,
  CarryOverInput,
} from "@/lib/validators/weekly-goal";
// The write rules live in lib/weekly-goals/mutations.ts, shared with the JMT
// mobile endpoints; each action below signs the person in, rate-limits where it
// always has, and passes its page revalidation in.
import {
  carryOverWeeklyGoalAs,
  createWeeklyGoalAs,
  deleteWeeklyGoalAs,
  editWeeklyGoalAs,
  nextPosition,
  setWeeklyGoalIncentiveAs,
  setWeeklyGoalPctAs,
} from "@/lib/weekly-goals/mutations";

type ActionOk<T> = T extends undefined ? { ok: true } : { ok: true } & T;
type ActionResult<T = undefined> = ActionOk<T> | { ok: false; error: string };

function revalidateWeeklyGoals() {
  revalidatePath("/weekly-goals");
  revalidatePath("/weekly-goals/dashboard");
  updateTag(CACHE_TAGS.weeklyGoals);
}

/**
 * Create one weekly-goal row. Non-admins can only file goals against
 * themselves; admins can file against anyone. The week is snapped to its
 * Monday defensively. Used by the fast-add row (one submit = one priority).
 */
export async function createWeeklyGoal(
  input: CreateWeeklyGoalInput,
): Promise<ActionResult<{ id: string }>> {
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  return createWeeklyGoalAs(me, input, { afterWrite: revalidateWeeklyGoals });
}

/** Edit a goal's content fields (client/subject/priority/flags/notes). */
export async function editWeeklyGoal(
  input: EditWeeklyGoalInput,
): Promise<ActionResult> {
  const me = await requireUser();
  return editWeeklyGoalAs(me, input, { afterWrite: revalidateWeeklyGoals });
}

/**
 * Set "% Done (Actual)". Owner enters it; admin (Manan) can overwrite. We
 * snapshot who moved it + when so the dashboard can show provenance.
 */
export async function setWeeklyGoalPct(
  input: SetPctDoneInput,
): Promise<ActionResult> {
  const me = await requireUser();
  return setWeeklyGoalPctAs(me, input, { afterWrite: revalidateWeeklyGoals });
}

/**
 * Carry a goal forward into a later week WITHOUT touching the original — used
 * when a priority wasn't finished, was only partly done, or simply repeats.
 * Writes a fresh row in the target week linked back via `carriedFromId`.
 */
export async function carryOverWeeklyGoal(
  input: CarryOverInput,
): Promise<ActionResult<{ id: string }>> {
  const me = await requireUser();
  return carryOverWeeklyGoalAs(me, input, { afterWrite: revalidateWeeklyGoals });
}

export async function deleteWeeklyGoal(input: { id: string }): Promise<ActionResult> {
  const me = await requireUser();
  return deleteWeeklyGoalAs(me, input, { afterWrite: revalidateWeeklyGoals });
}

/* ================================================================== */
/* Bulk import from CSV / Excel / Google Sheets                         */
/* ================================================================== */

/** Normalise a header cell for fuzzy matching: lowercase, alphanumerics only. */
function normHeader(s: unknown): string {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Which weekly-goal field a spreadsheet column maps to (or null to ignore). */
type ImportField =
  | "client"
  | "subject"
  | "priority"
  | "incentive"
  | "kpi"
  | "target"
  | "pctDone"
  | "explanation"
  | "link"
  | "employee";

function mapHeader(raw: string): ImportField | null {
  const h = normHeader(raw);
  if (!h) return null;
  // Order matters: check the more specific tokens first.
  if (h.includes("employee") || h.includes("assignee") || h.includes("doer") || h.includes("teammember") || h === "email")
    return "employee";
  if (h.includes("client")) return "client";
  if (h.includes("subject")) return "subject";
  if (h.includes("priority") || h === "prio") return "priority";
  if (h.includes("incentive")) return "incentive";
  if (h.includes("kpi")) return "kpi";
  if (h.includes("target")) return "target";
  if (h.includes("percent") || h.includes("%") || h.includes("pct") || h.includes("done") || h.includes("actual"))
    return "pctDone";
  if (h.includes("explanation") || h.includes("explain") || h.includes("note") || h.includes("remark") || h.includes("comment"))
    return "explanation";
  if (h.includes("link") || h.includes("url") || h.includes("proof")) return "link";
  return null; // Sr. No. and anything unrecognised is skipped.
}

function parsePriority(raw: unknown): TaskPriority {
  const v = normHeader(raw);
  if (!v) return "imp_not_urgent";
  if (v === "1" || v.includes("critical")) return "imp_urgent";
  if (v === "3" || (v.includes("noti") && v.includes("urgent")) || v === "urgent") return "not_imp_urgent";
  if (v === "4" || v.includes("normal") || v.includes("low")) return "not_imp_not_urgent";
  if (v === "2" || v.includes("important")) return "imp_not_urgent";
  // Eisenhower phrasings: "important & urgent" → critical.
  if (v.includes("imp") && v.includes("urgent") && !v.includes("not")) return "imp_urgent";
  return "imp_not_urgent";
}

function parseYesNo(raw: unknown): boolean {
  const v = normHeader(raw);
  return v === "yes" || v === "y" || v === "true" || v === "1" || v === "✓" || v === "done";
}

function parsePct(raw: unknown): number {
  const n = Math.round(Number(String(raw ?? "").replace(/[^0-9.\-]/g, "")));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function cleanText(raw: unknown, max: number): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  return s.slice(0, max);
}

/**
 * Import many weekly goals at once from an uploaded CSV / Excel file (the same
 * format you'd export from Google Sheets). The first row must be headers whose
 * names match the Weekly Goals columns (Client, Subject, Priority, Incentive,
 * KPI, Target, % Done, Explanation, Link). Each remaining row becomes one goal
 * in the chosen week.
 *
 * Targeting:
 *  - Non-admins: every row is filed against themselves (any Employee column is
 *    ignored).
 *  - Admins: rows go to `employeeId` (the person in view). If the file has an
 *    Employee/Email column, each row can override that to fan out across people.
 */
export async function importWeeklyGoals(
  formData: FormData,
): Promise<ActionResult<{ imported: number; skipped: number; warnings: string[] }>> {
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const file = formData.get("file");
  const weekStartRaw = String(formData.get("weekStart") ?? "");
  const scopedEmployee = String(formData.get("employeeId") ?? "");
  if (!(file instanceof File)) return { ok: false, error: "No file uploaded" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartRaw)) return { ok: false, error: "Invalid week" };
  const weekStart = mondayOf(weekStartRaw);

  // Parse the workbook (xlsx handles .xlsx, .xls and .csv transparently).
  let matrix: unknown[][];
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buf, { type: "buffer" });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) return { ok: false, error: "The file has no sheets" };
    const ws = wb.Sheets[sheetName]!;
    matrix = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: "" }) as unknown[][];
  } catch (err) {
    return { ok: false, error: `Could not read file: ${err instanceof Error ? err.message : String(err)}` };
  }

  if (matrix.length < 2) return { ok: false, error: "File needs a header row and at least one data row" };

  // Build the column → field map from the first row.
  const headerRow = matrix[0] ?? [];
  const colMap: (ImportField | null)[] = headerRow.map((c) => mapHeader(String(c)));
  if (!colMap.some((f) => f && f !== "employee")) {
    return {
      ok: false,
      error: "Couldn't recognise any columns. Make sure the first row has headers like Client, Subject, Priority, Target, % Done.",
    };
  }

  // For admins, resolve an optional per-row Employee/Email column against the
  // roster (by name or email). Non-admins always file against themselves.
  const roster = me.isAdmin
    ? await db
        .select({ id: employees.id, name: employees.name, email: employees.email })
        .from(employees)
        .where(eq(employees.isActive, true))
    : [];
  const byName = new Map(roster.map((e) => [normHeader(e.name), e.id]));
  const byEmail = new Map(roster.map((e) => [String(e.email ?? "").toLowerCase().trim(), e.id]));

  const warnings: string[] = [];
  // Goals grouped by their target employee so positions stay sequential.
  const pending = new Map<string, Array<Omit<typeof weeklyGoals.$inferInsert, "employeeId" | "weekStart" | "position">>>();

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r] ?? [];
    const get = (field: ImportField): unknown => {
      const idx = colMap.indexOf(field);
      return idx === -1 ? "" : row[idx];
    };

    const client = cleanText(get("client"), 160);
    const subject = cleanText(get("subject"), 160);
    const target = cleanText(get("target"), 2000);
    const explanation = cleanText(get("explanation"), 4000);
    // Skip fully-blank rows silently.
    if (!client && !subject && !target && !explanation) continue;

    // Resolve target employee.
    let employeeId = me.isAdmin ? scopedEmployee : me.id;
    if (me.isAdmin) {
      const empCell = String(get("employee") ?? "").trim();
      if (empCell) {
        const resolved = byEmail.get(empCell.toLowerCase()) ?? byName.get(normHeader(empCell));
        // A name that matches nobody must not fall back to the person in view.
        if (!resolved) {
          warnings.push(`Row ${r + 1}: employee "${empCell}" not found — skipped.`);
          continue;
        }
        employeeId = resolved;
      }
    }
    if (!employeeId || employeeId === "all") {
      warnings.push(`Row ${r + 1}: no team member to assign — pick a person first or add an Employee column.`);
      continue;
    }

    let linkUrl = cleanText(get("link"), 2000);
    if (linkUrl && !/^https?:\/\//i.test(linkUrl)) linkUrl = `https://${linkUrl}`;

    const list = pending.get(employeeId) ?? [];
    list.push({
      client,
      subject,
      priority: parsePriority(get("priority")),
      incentive: parseYesNo(get("incentive")),
      kpi: parseYesNo(get("kpi")),
      targetDone: target,
      pctDone: parsePct(get("pctDone")),
      explanation,
      linkUrl,
      createdById: me.id,
      updatedById: me.id,
    });
    pending.set(employeeId, list);
  }

  let imported = 0;
  try {
    for (const [employeeId, goals] of pending) {
      let position = await nextPosition(employeeId, weekStart);
      const values = goals.map((g) => ({ ...g, employeeId, weekStart, position: position++ }));
      if (values.length === 0) continue;
      await db.insert(weeklyGoals).values(values);
      imported += values.length;
    }
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }

  const skipped = matrix.length - 1 - imported;
  revalidateWeeklyGoals();
  return { ok: true, imported, skipped: Math.max(0, skipped), warnings: warnings.slice(0, 20) };
}

/* ================================================================== */
/* Weekly-goal incentive — admin attaches a ₹ amount when incentive=Yes,*/
/* which flows into the Incentive ledger (source='weekly_goal').        */
/* ================================================================== */

/** Admin sets the incentive flag + amount on a weekly goal. When incentive is
 *  Yes with amount > 0 we upsert a pending Incentive entry linked by source_ref
 *  = goal id; otherwise we remove any entry. Idempotent, never disturbs an
 *  approved/paid entry's verdict. */
export async function setWeeklyGoalIncentive(input: {
  id: string;
  incentive: boolean;
  amount: number;
}): Promise<ActionResult> {
  const me = await requireAdmin();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  return setWeeklyGoalIncentiveAs(me, input, { afterWrite: revalidateWeeklyGoals });
}
