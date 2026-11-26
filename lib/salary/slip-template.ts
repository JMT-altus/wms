import { z } from "zod";

/**
 * The salary slip template: how a slip LOOKS — its company header, title, which employee details and salary lines show
 * and in what order, and its spacing. It never changes a figure: every value on a slip is the salary run's own stored
 * value, formatted as the Salary pages format it (lib/salary/slip-model.ts). One template drives both View slip (HTML)
 * and Download PDF, so the two can't drift apart.
 *
 * Templates are saved as numbered versions (migration 0143, salary_slip_templates). A slip uses the newest version that
 * was in force when its salary run was generated, unless a later version was saved "for slips already generated too"
 * (resolveTemplate). Until a version is saved, DEFAULT_SLIP_TEMPLATE is used. Pure and browser-safe.
 */

/** The salary lines a slip can show — exactly the run's existing figures; nothing new is calculated. */
export const SLIP_ROW_KEYS = ["monthlyCtc", "perDayRate", "payableDays", "lateDeduction", "gross", "pt", "tds", "advances", "pendingBalance", "netPayable", "paymentStatus"] as const;
export type SlipRowKey = (typeof SLIP_ROW_KEYS)[number];

export const SLIP_ROWS: Record<SlipRowKey, { label: string; hint: string; total?: boolean; zeroable?: boolean }> = {
  monthlyCtc: { label: "Monthly CTC", hint: "The annual CTC stored with the run, divided by 12." },
  perDayRate: { label: "Per-day rate", hint: "Monthly CTC divided by the month's calendar days." },
  payableDays: { label: "Payable days", hint: "The run's payable days, of the month's calendar days." },
  lateDeduction: { label: "Late deduction", hint: "Days deducted for late marks.", zeroable: true },
  gross: { label: "Gross earnings", hint: "The run's gross salary.", total: true },
  pt: { label: "Professional tax", hint: "Deducted.", zeroable: true },
  tds: { label: "TDS", hint: "Deducted.", zeroable: true },
  advances: { label: "Advances", hint: "Advances taken this month, deducted.", zeroable: true },
  pendingBalance: { label: "Pending balance brought forward", hint: "The part of an earlier month's pay not disbursed then, carried in.", zeroable: true },
  netPayable: { label: "Net payable", hint: "The run's net pay.", total: true },
  paymentStatus: { label: "Payment status", hint: "Paid, partly paid or payment pending, as the Salary pages show it." },
};

/** Employee details a slip can show under the employee's name (the system records no employee ID or code). */
export const SLIP_EMPLOYEE_KEYS = ["designation", "salaryPeriod", "financialYear", "calendarDays", "payingEntity"] as const;
export type SlipEmployeeKey = (typeof SLIP_EMPLOYEE_KEYS)[number];
export const SLIP_EMPLOYEE_FIELDS: Record<SlipEmployeeKey, string> = {
  designation: "Designation",
  salaryPeriod: "Salary period",
  financialYear: "Financial year",
  calendarDays: "Calendar days",
  payingEntity: "Paying entity",
};

export type Align = "left" | "center" | "right";
export type LogoPosition = "left" | "right" | "above";

export interface SlipTemplate {
  header: {
    /** Blank: the employee's paying entity (or the organisation's name in Admin settings). */
    companyName: string;
    uppercase: boolean;
    address: string;
    contact: string;
    align: Align;
    /** The company name's size, in points. */
    fontSize: number;
    /** Space between the header's lines, in points. */
    spacing: number;
    showLogo: boolean;
    /** A PNG or JPEG as a data URL, kept with the template version. */
    logo: string | null;
    logoHeight: number;
    logoPosition: LogoPosition;
  };
  title: { text: string; showPeriod: boolean };
  employee: { fields: { key: SlipEmployeeKey; visible: boolean }[] };
  /** Every salary line once, in display order; a blank label is the line's own name. */
  rows: { key: SlipRowKey; visible: boolean; label: string }[];
  design: {
    /** Body text, in points. */
    fontSize: number;
    /** Space between sections, in points. */
    sectionSpacing: number;
    dividers: boolean;
    hideZeroRows: boolean;
    showStripe: boolean;
    showHeader: boolean;
    showFooter: boolean;
    footerText: string;
    /** Page margins, in points. */
    margin: number;
  };
}

export const SLIP_LIMITS = {
  companyName: 120,
  address: 300,
  addressLines: 4,
  contact: 160,
  title: 40,
  rowLabel: 60,
  footerText: 240,
  /** The logo file, decoded. */
  logoBytes: 300 * 1024,
  headerFontSize: [14, 30],
  headerSpacing: [2, 20],
  logoHeight: [16, 80],
  bodyFontSize: [9, 13],
  sectionSpacing: [6, 28],
  margin: [24, 72],
} as const;

/**
 * Why a template can't be saved while the database lacks update 0143 (table salary_slip_templates) — said the same way
 * by the editor and by the server, which refuses the save. Only people holding the template permission see it.
 */
export const SLIP_TEMPLATES_NOT_READY =
  "Saving templates needs database update 0143 (salary slip templates), which hasn't been applied to this database yet. Ask an administrator to apply it. Until then salary slips keep their current look, and you can still design and preview a template.";

/** Where the editor asks for a PDF of the unsaved template: app/(app)/salary-slip/template/preview/route.ts. */
export const SLIP_PREVIEW_URL = "/salary-slip/template/preview";

export const DEFAULT_SLIP_TEMPLATE: SlipTemplate = {
  header: { companyName: "", uppercase: true, address: "", contact: "", align: "left", fontSize: 22, spacing: 6, showLogo: false, logo: null, logoHeight: 40, logoPosition: "left" },
  title: { text: "Salary Slip", showPeriod: true },
  employee: { fields: SLIP_EMPLOYEE_KEYS.map((key) => ({ key, visible: key !== "payingEntity" })) },
  rows: SLIP_ROW_KEYS.map((key) => ({ key, visible: true, label: "" })),
  design: { fontSize: 11, sectionSpacing: 14, dividers: true, hideZeroRows: true, showStripe: true, showHeader: true, showFooter: true, footerText: "Generated by the payroll system from the month's attendance and the employee's salary profile.", margin: 44 },
};

/**
 * Text a PDF can print with its built-in fonts: Latin letters and digits, common punctuation and the rupee sign. Anything
 * else (another script, emoji) would print as stray symbols, so a template refuses it with the character named.
 */
const PRINTABLE = /^[ -~ -ÿ₹–—‘’“”•…€\n\r]*$/;
export function unprintable(text: string): string | null {
  if (PRINTABLE.test(text)) return null;
  const bad = [...text].find((c) => !PRINTABLE.test(c));
  return bad ?? null;
}
const printable = (max: number, what: string) =>
  z
    .string()
    .max(max, `${what} can be up to ${max} characters.`)
    .superRefine((v, ctx) => {
      const bad = unprintable(v);
      if (bad) ctx.addIssue({ code: "custom", message: `${what} has a character a PDF can't print: “${bad}”. Use Latin letters, digits and common punctuation.` });
    });
const between = (lo: number, hi: number, what: string) => {
  const message = `${what} must be from ${lo} to ${hi}.`;
  return z.number({ error: message }).finite(message).min(lo, message).max(hi, message);
};

const LOGO_RE = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
/** The logo's bytes, when it is a PNG or JPEG data URL that really is one and isn't too big; otherwise why not. */
export function decodeLogo(dataUrl: string): { ok: true; bytes: Uint8Array; mime: "image/png" | "image/jpeg" } | { ok: false; error: string } {
  const m = LOGO_RE.exec(dataUrl);
  if (!m) return { ok: false, error: "The logo must be a PNG or JPEG image." };
  const bin = typeof atob === "function" ? atob(m[2]!) : Buffer.from(m[2]!, "base64").toString("binary");
  if (bin.length > SLIP_LIMITS.logoBytes) return { ok: false, error: `The logo can be up to ${SLIP_LIMITS.logoBytes / 1024} KB.` };
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (m[1] === "png" ? !png : !jpeg) return { ok: false, error: "The logo file isn't the image it says it is." };
  return { ok: true, bytes, mime: m[1] === "png" ? "image/png" : "image/jpeg" };
}

const RowSchema = z.object({ key: z.enum(SLIP_ROW_KEYS), visible: z.boolean(), label: printable(SLIP_LIMITS.rowLabel, "A line's label") }).strict();
const FieldSchema = z.object({ key: z.enum(SLIP_EMPLOYEE_KEYS), visible: z.boolean() }).strict();

/** A template as it is saved: complete, every value within its limits, every line and field exactly once. */
export const SlipTemplateSchema = z
  .object({
    header: z
      .object({
        companyName: printable(SLIP_LIMITS.companyName, "The company name"),
        uppercase: z.boolean(),
        address: printable(SLIP_LIMITS.address, "The address").refine((v) => v.split(/\r?\n/).length <= SLIP_LIMITS.addressLines, `The address can have up to ${SLIP_LIMITS.addressLines} lines.`),
        contact: printable(SLIP_LIMITS.contact, "The contact details"),
        align: z.enum(["left", "center", "right"]),
        fontSize: between(SLIP_LIMITS.headerFontSize[0], SLIP_LIMITS.headerFontSize[1], "The header font size"),
        spacing: between(SLIP_LIMITS.headerSpacing[0], SLIP_LIMITS.headerSpacing[1], "The header spacing"),
        showLogo: z.boolean(),
        logo: z
          .string()
          .nullable()
          .superRefine((v, ctx) => {
            if (v === null) return;
            const d = decodeLogo(v);
            if (!d.ok) ctx.addIssue({ code: "custom", message: d.error });
          }),
        logoHeight: between(SLIP_LIMITS.logoHeight[0], SLIP_LIMITS.logoHeight[1], "The logo height"),
        logoPosition: z.enum(["left", "right", "above"]),
      })
      .strict(),
    title: z.object({ text: printable(SLIP_LIMITS.title, "The title").refine((v) => v.trim().length > 0, "The title can't be blank."), showPeriod: z.boolean() }).strict(),
    employee: z
      .object({ fields: z.array(FieldSchema).length(SLIP_EMPLOYEE_KEYS.length) })
      .strict()
      .refine((e) => new Set(e.fields.map((f) => f.key)).size === SLIP_EMPLOYEE_KEYS.length, "Each employee detail must be listed once."),
    rows: z
      .array(RowSchema)
      .length(SLIP_ROW_KEYS.length)
      .refine((rows) => new Set(rows.map((r) => r.key)).size === SLIP_ROW_KEYS.length, "Each salary line must be listed once.")
      .refine((rows) => rows.some((r) => r.visible), "Show at least one salary line."),
    design: z
      .object({
        fontSize: between(SLIP_LIMITS.bodyFontSize[0], SLIP_LIMITS.bodyFontSize[1], "The body font size"),
        sectionSpacing: between(SLIP_LIMITS.sectionSpacing[0], SLIP_LIMITS.sectionSpacing[1], "The section spacing"),
        dividers: z.boolean(),
        hideZeroRows: z.boolean(),
        showStripe: z.boolean(),
        showHeader: z.boolean(),
        showFooter: z.boolean(),
        footerText: printable(SLIP_LIMITS.footerText, "The footer text"),
        margin: between(SLIP_LIMITS.margin[0], SLIP_LIMITS.margin[1], "The page margin"),
      })
      .strict(),
  })
  .strict();

/** The first problem with a template, in words, or null when it can be saved. */
export function templateProblem(raw: unknown): string | null {
  const p = SlipTemplateSchema.safeParse(raw);
  return p.success ? null : (p.error.issues[0]?.message ?? "The template couldn't be read.");
}

/**
 * A stored template, made complete: anything it lacks (a version saved before a setting existed) takes the default;
 * lines or details it doesn't know are dropped, missing ones are added at the end. Never throws: an unreadable value
 * falls back to the default, so a slip always renders.
 */
export function normalizeTemplate(raw: unknown): SlipTemplate {
  const d = DEFAULT_SLIP_TEMPLATE;
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof SlipTemplate, unknown>>;
  const part = <T extends object>(v: unknown, def: T): T => ({ ...def, ...(v && typeof v === "object" ? (v as Partial<T>) : {}) });
  const rowsIn = Array.isArray(o.rows) ? (o.rows as { key?: unknown; visible?: unknown; label?: unknown }[]) : [];
  const rows: SlipTemplate["rows"] = [];
  for (const r of rowsIn) {
    if (!(SLIP_ROW_KEYS as readonly unknown[]).includes(r?.key) || rows.some((x) => x.key === r.key)) continue;
    rows.push({ key: r.key as SlipRowKey, visible: r.visible !== false, label: typeof r.label === "string" ? r.label : "" });
  }
  for (const key of SLIP_ROW_KEYS) if (!rows.some((r) => r.key === key)) rows.push({ key, visible: true, label: "" });
  const fieldsIn = Array.isArray((o.employee as { fields?: unknown } | undefined)?.fields) ? ((o.employee as { fields: { key?: unknown; visible?: unknown }[] }).fields) : [];
  const fields: SlipTemplate["employee"]["fields"] = [];
  for (const f of fieldsIn) {
    if (!(SLIP_EMPLOYEE_KEYS as readonly unknown[]).includes(f?.key) || fields.some((x) => x.key === f.key)) continue;
    fields.push({ key: f.key as SlipEmployeeKey, visible: f.visible !== false });
  }
  for (const key of SLIP_EMPLOYEE_KEYS) if (!fields.some((f) => f.key === key)) fields.push({ key, visible: d.employee.fields.find((x) => x.key === key)!.visible });
  const candidate: SlipTemplate = { header: part(o.header, d.header), title: part(o.title, d.title), employee: { fields }, rows, design: part(o.design, d.design) };
  // Anything out of range or of the wrong kind: that section's defaults (a slip must always render).
  const checked = SlipTemplateSchema.safeParse(candidate);
  if (checked.success) return checked.data;
  const sections = ["header", "title", "design"] as const;
  const fixed = { ...candidate };
  for (const s of sections) {
    const one = SlipTemplateSchema.shape[s].safeParse(candidate[s]);
    if (!one.success) (fixed as Record<string, unknown>)[s] = d[s];
  }
  if (!fixed.rows.some((r) => r.visible)) fixed.rows = d.rows;
  return SlipTemplateSchema.safeParse(fixed).success ? fixed : d;
}

/** A saved version, as the slips choose between them. */
export interface TemplateVersion {
  versionNo: number;
  createdAt: Date;
  appliesToEarlier: boolean;
  settings: unknown;
}

/**
 * The version a slip uses: the newest one that was in force when its salary run was generated — or a later one saved
 * "for slips already generated too", which then applies to every slip generated before it. No version: the default.
 */
export function resolveTemplate(versions: readonly TemplateVersion[], runCreatedAt: Date): { template: SlipTemplate; versionNo: number | null } {
  const newestFirst = [...versions].sort((a, b) => b.versionNo - a.versionNo);
  const v = newestFirst.find((x) => x.createdAt.getTime() <= runCreatedAt.getTime() || x.appliesToEarlier);
  return v ? { template: normalizeTemplate(v.settings), versionNo: v.versionNo } : { template: DEFAULT_SLIP_TEMPLATE, versionNo: null };
}
