import { describe, expect, it } from "vitest";
import { APPRAISAL_LETTER_SECTIONS } from "@/lib/hr/appraisal-letters";
import { DURING_EMPLOYMENT_SECTIONS } from "@/lib/hr/during-employment";
import { EXIT_SECTIONS } from "@/lib/hr/exit";
import { CTC_COMPONENTS, ctcValues } from "@/lib/hr/letters/ctc";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import type { LetterBlock } from "@/lib/hr/letters/types";
import { POST_APPOINTMENT_SECTIONS } from "@/lib/hr/post-appointment";
import { POST_INTERVIEW_SECTIONS } from "@/lib/hr/post-interview";

/** Sections that are screens of their own, not letters. */
const CUSTOM = ["candidate-records", "onboarding-form", "declaration-status", "induction", "appraisal", "exit-interview-handover"];

const slugs = [
  ...POST_INTERVIEW_SECTIONS,
  ...POST_APPOINTMENT_SECTIONS,
  ...DURING_EMPLOYMENT_SECTIONS,
  ...APPRAISAL_LETTER_SECTIONS,
  ...EXIT_SECTIONS,
]
  .map((s) => s.slug as string)
  .filter((s) => !CUSTOM.includes(s));

/** The strings the letter studio parses for blanks. */
function richStrings(b: LetterBlock): string[] {
  if (b.t === "ul") return b.items;
  if (b.t === "table") return b.rows.flat();
  return b.t === "sign" ? [] : [b.text];
}

const TOKEN = /\{\{([^{}]+)\}\}/g;
const textOf = (key: string) => LETTER_TEMPLATES[key]!.blocks.flatMap(richStrings);

describe("HR letter templates", () => {
  it("has exactly one template for every letter section", () => {
    expect(Object.keys(LETTER_TEMPLATES).sort()).toEqual([...slugs].sort());
    for (const [key, t] of Object.entries(LETTER_TEMPLATES)) {
      expect(t.key).toBe(key);
      expect(t.blocks.length).toBeGreaterThan(0);
      expect(t.recipients.length).toBeGreaterThan(0);
    }
  });

  it.each(slugs)("%s: every blank parses", (slug) => {
    for (const s of textOf(slug)) {
      for (const [, body] of s.matchAll(TOKEN)) {
        const parts = body!.split("|");
        expect(parts.length, body).toBeLessThanOrEqual(3);
        expect(parts[0], body).toMatch(/^[a-z][A-Za-z0-9]*$/);
        expect([undefined, "text", "date", "long", "department", "employee"], body).toContain(parts[2]);
      }
      // No half-written blank or bold marker left over.
      expect(s.replace(TOKEN, "")).not.toMatch(/\{|\}/);
      expect((s.match(/\*\*/g)?.length ?? 0) % 2, s).toBe(0);
    }
  });

  it("carries no reference-company branding", () => {
    expect(JSON.stringify(LETTER_TEMPLATES)).not.toMatch(/altus|colloquium|shastra/i);
  });

  it("uses the CTC calculator's blank names", () => {
    const ctc = LETTER_TEMPLATES["ctc-breakup-letter"]!;
    expect(ctc.ctcCalculator).toBe(true);
    expect(LETTER_TEMPLATES["appraisal-promotion-letter"]!.ctcCalculator).toBe(true);
    const used = new Set(textOf(ctc.key).flatMap((s) => [...s.matchAll(TOKEN)].map((m) => m[1]!.split("|")[0]!)));
    const computed = Object.keys(ctcValues(600000, Object.fromEntries(CTC_COMPONENTS.map((c) => [c.key, c.pct]))));
    expect(computed.filter((k) => !used.has(k))).toEqual([]);
  });

  it("has all 19 appointment letter clauses", () => {
    const headings = LETTER_TEMPLATES["appointment-letter"]!.blocks.flatMap((b) => (b.t === "h" ? [b.text] : []));
    const numbers = headings.map((h) => Number.parseInt(h, 10)).filter((n) => !Number.isNaN(n));
    expect(numbers).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  });
});
