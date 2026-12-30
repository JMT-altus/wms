// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { defaultDesign, designProblem } from "@/lib/hr/letters/design";
import { renderLetterPdf } from "@/lib/hr/letters/pdf";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";

describe("HR letter template design", () => {
  it.each(Object.keys(LETTER_TEMPLATES))("%s: the original wording is valid and draws as a PDF", async (key) => {
    const design = defaultDesign(LETTER_TEMPLATES[key]!);
    expect(designProblem(design)).toBeNull();
    const pdf = await renderLetterPdf(design, { entity: "JMT Drive Solutions", today: "2026-12-28", title: key });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("refuses a half-written field", () => {
    const design = defaultDesign(LETTER_TEMPLATES["experience-letter"]!);
    design.blocks[0] = { visible: true, block: { t: "p", text: "Dear {{name|Name}" } };
    expect(designProblem(design)).toContain("Part 1");
  });

  it("refuses a logo that is not an image", () => {
    const design = defaultDesign(LETTER_TEMPLATES["experience-letter"]!);
    design.header.logo = "data:image/png;base64,aGVsbG8=";
    expect(designProblem(design)).not.toBeNull();
  });
});
