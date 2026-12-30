import { z } from "zod";
import { decodeLogo } from "@/lib/salary/slip-template";
import type { LetterBlock, LetterTemplate } from "./types";

/**
 * How one HR letter looks and reads: company header, wording (blocks that can be edited, hidden and reordered) and
 * page design. The built-in template (templates.ts) is the default until a version is saved. Pure and browser-safe.
 */
export const LETTER_TOKEN = /(\{\{[^}]+\}\}|\*\*[^*]+\*\*)/g;
export const LETTER_LIMITS = { blocks: 150, text: 8000, items: 60, rows: 40, cols: 6 } as const;
export const BLANK_TYPES = ["text", "date", "long", "department", "employee"] as const;

/** Blanks that are filled in from the chosen person or the toolbar, offered in the editor's "Insert field" list. */
export const INSERT_FIELDS: ReadonlyArray<readonly [label: string, token: string]> = [
  ["Person's name", "{{name|Recipient Name}}"],
  ["Company (paying entity)", "{{entity|Company}}"],
  ["Letter date", "{{today|Letter date|date}}"],
  ["Designation", "{{designation|Designation}}"],
  ["Position applied for", "{{position|Position}}"],
  ["Department", "{{department|Department|department}}"],
  ["Reporting manager", "{{managerName|Reporting Manager|employee}}"],
  ["Address", "{{address|Address|long}}"],
  ["Email", "{{email|Email ID}}"],
  ["Phone", "{{phone|Contact Number}}"],
  ["Employee ID", "{{employeeId|Employee ID}}"],
];

const str = (max: number = LETTER_LIMITS.text) => z.string().max(max, `Text can be up to ${max} characters.`);
const num = (lo: number, hi: number, what: string) => z.number({ message: `${what} must be a number.` }).min(lo, `${what} must be ${lo} to ${hi}.`).max(hi, `${what} must be ${lo} to ${hi}.`);

const Block: z.ZodType<LetterBlock> = z.discriminatedUnion("t", [
  z.object({ t: z.literal("p"), text: str() }),
  z.object({ t: z.literal("h"), text: str() }),
  z.object({ t: z.literal("title"), text: str() }),
  z.object({ t: z.literal("ul"), items: z.array(str()).max(LETTER_LIMITS.items) }),
  z.object({ t: z.literal("table"), rows: z.array(z.array(str()).max(LETTER_LIMITS.cols)).max(LETTER_LIMITS.rows), head: z.array(str()).max(LETTER_LIMITS.cols).optional() }),
  z.object({ t: z.literal("sign"), who: str(200) }),
]);

export const LetterDesignSchema = z.object({
  header: z.object({
    show: z.boolean(),
    companyName: str(120),
    contact: str(200),
    address: str(400),
    align: z.enum(["left", "center", "right"]),
    fontSize: num(10, 36, "Name size"),
    uppercase: z.boolean(),
    showLogo: z.boolean(),
    /** An uploaded PNG/JPEG data URL; null uses the JMT logo. */
    logo: z.string().max(420_000).nullable().refine((v) => v === null || decodeLogo(v).ok, "The logo must be a PNG or JPEG up to 300 KB."),
    logoHeight: num(16, 80, "Logo height"),
    logoPosition: z.enum(["left", "right", "above"]),
  }),
  heading: str(200),
  blocks: z.array(z.object({ visible: z.boolean(), block: Block })).max(LETTER_LIMITS.blocks),
  style: z.object({
    fontSize: num(8, 16, "Text size"),
    sectionSpacing: num(2, 30, "Section spacing"),
    margin: num(24, 90, "Page margins"),
    stripe: z.boolean(),
    showSignature: z.boolean(),
    signatureRole: str(120),
    showFooter: z.boolean(),
    footerText: str(300),
  }),
});
export type LetterDesign = z.infer<typeof LetterDesignSchema>;

export function defaultDesign(template: LetterTemplate): LetterDesign {
  return {
    header: { show: true, companyName: "", contact: "", address: "", align: "left", fontSize: 18, uppercase: false, showLogo: true, logo: null, logoHeight: 30, logoPosition: "left" },
    heading: "",
    blocks: template.blocks.map((block) => ({ visible: true, block: structuredClone(block) })),
    style: { fontSize: 10.5, sectionSpacing: 9, margin: 48, stripe: false, showSignature: (template.signature ?? "standard") === "standard", signatureRole: "Human Resources", showFooter: false, footerText: "" },
  };
}

export function blockStrings(b: LetterBlock): string[] {
  if (b.t === "ul") return b.items;
  if (b.t === "table") return [...(b.head ?? []), ...b.rows.flat()];
  return b.t === "sign" ? [] : [b.text];
}

/** Why a design can't be saved, in words; null when it can. A half-typed blank would print as raw braces. */
export function designProblem(design: LetterDesign): string | null {
  const parsed = LetterDesignSchema.safeParse(design);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "The template couldn't be read.";
  for (const [i, { block }] of design.blocks.entries()) {
    for (const s of blockStrings(block)) {
      for (const [, body] of s.matchAll(/\{\{([^{}]+)\}\}/g)) {
        const [name = "", , type = "text"] = body!.split("|");
        if (!/^[a-z][A-Za-z0-9]*$/.test(name) || !(BLANK_TYPES as readonly string[]).includes(type)) return `Part ${i + 1} has a field that isn't written correctly: {{${body}}}`;
      }
      if (/[{}]/.test(s.replace(/\{\{[^{}]+\}\}/g, ""))) return `Part ${i + 1} has a half-written field. A field looks like {{name|Recipient Name}}.`;
    }
  }
  return null;
}
