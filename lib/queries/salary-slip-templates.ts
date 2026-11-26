import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { salarySlipTemplates } from "@/db/schema";
import { DEFAULT_SLIP_TEMPLATE, normalizeTemplate, resolveTemplate, type SlipTemplate } from "@/lib/salary/slip-template";

/**
 * Saved salary slip template versions (migration 0143). Until 0143 is in the database every slip uses the built-in
 * template and nothing can be saved. The server log says so once; the template editor — seen only by people holding the
 * template permission — says the database update is needed (SLIP_TEMPLATES_NOT_READY). Salary slips themselves say nothing.
 */
type Q = Pick<typeof db, "execute" | "select" | "insert" | "transaction">;
const rowsOf = <T>(r: unknown) => (Array.isArray(r) ? r : ((r as { rows?: unknown[] }).rows ?? [])) as T[];

let warnedMissing = false;
export async function slipTemplatesReady(q: Pick<typeof db, "execute"> = db): Promise<boolean> {
  const ok = rowsOf<{ ok: boolean }>(await q.execute(sql`select to_regclass('public.salary_slip_templates') is not null as ok`))[0]?.ok === true;
  if (!ok && !warnedMissing) {
    warnedMissing = true;
    console.warn("[salary-slip] Saved salary slip templates are off: database migration 0143 (salary_slip_templates) isn't applied. Every slip uses the built-in template, and saving is refused, until it is.");
  }
  return ok;
}

export interface TemplateVersionInfo {
  versionNo: number;
  createdAt: Date;
  appliesToEarlier: boolean;
  createdByName: string;
}

/** Every saved version, newest first — without their settings (a logo can be large). */
export async function listTemplateVersions(q: Q = db): Promise<TemplateVersionInfo[]> {
  if (!(await slipTemplatesReady(q))) return [];
  return q
    .select({ versionNo: salarySlipTemplates.versionNo, createdAt: salarySlipTemplates.createdAt, appliesToEarlier: salarySlipTemplates.appliesToEarlier, createdByName: salarySlipTemplates.createdByName })
    .from(salarySlipTemplates)
    .orderBy(desc(salarySlipTemplates.versionNo));
}

async function settingsOf(q: Q, versionNo: number): Promise<SlipTemplate> {
  const [row] = await q.select({ settings: salarySlipTemplates.settings }).from(salarySlipTemplates).where(eq(salarySlipTemplates.versionNo, versionNo));
  return row ? normalizeTemplate(row.settings) : DEFAULT_SLIP_TEMPLATE;
}

/** The newest saved template (what the editor opens with), or the built-in one. */
export async function latestTemplate(q: Q = db): Promise<{ template: SlipTemplate; versionNo: number | null }> {
  const [newest] = await listTemplateVersions(q);
  return newest ? { template: await settingsOf(q, newest.versionNo), versionNo: newest.versionNo } : { template: DEFAULT_SLIP_TEMPLATE, versionNo: null };
}

/**
 * The template a salary run's slip uses (lib/salary/slip-template.ts resolveTemplate). A failure to read the saved
 * templates is logged and the slip still renders with the built-in layout: its figures never depend on the template.
 */
export async function templateForRun(runCreatedAt: Date, q: Q = db): Promise<{ template: SlipTemplate; versionNo: number | null }> {
  try {
    const versions = await listTemplateVersions(q);
    const chosen = resolveTemplate(
      versions.map((v) => ({ ...v, settings: null })),
      runCreatedAt,
    );
    return chosen.versionNo === null ? chosen : { template: await settingsOf(q, chosen.versionNo), versionNo: chosen.versionNo };
  } catch (err) {
    console.error("[salary-slip] couldn't read the saved templates; using the built-in one", err instanceof Error ? err.message : err);
    return { template: DEFAULT_SLIP_TEMPLATE, versionNo: null };
  }
}

/** Saves a new version (the template is already checked). One at a time: concurrent saves get consecutive numbers. */
export async function saveTemplateVersion(actor: { id: string; name: string }, template: SlipTemplate, appliesToEarlier: boolean, q: Q = db): Promise<number> {
  return q.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('salary_slip_templates'))`);
    const versionNo = Number(rowsOf<{ next: number }>(await tx.execute(sql`select coalesce(max(version_no), 0) + 1 as next from salary_slip_templates`))[0]?.next ?? 1);
    await tx.insert(salarySlipTemplates).values({ versionNo, settings: template, appliesToEarlier, createdById: actor.id, createdByName: actor.name.trim().slice(0, 200) || "—" });
    return versionNo;
  });
}
