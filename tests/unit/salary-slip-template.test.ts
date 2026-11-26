import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_SLIP_TEMPLATE, SLIP_EMPLOYEE_KEYS, SLIP_ROW_KEYS, decodeLogo, normalizeTemplate, resolveTemplate, templateProblem, type SlipTemplate } from "@/lib/salary/slip-template";

// The salary slip template's rules (lib/salary/slip-template.ts): what may be saved, how a stored version is made
// complete, and which version a slip uses. Pure; invented values only.
const clone = (): SlipTemplate => structuredClone(DEFAULT_SLIP_TEMPLATE);
const PNG = `data:image/png;base64,${readFileSync(resolve(__dirname, "../../public/logo.png")).toString("base64")}`;

describe("what may be saved", () => {
  it("the built-in template is valid, lists every salary line and employee detail once, and shows them all but the paying entity", () => {
    expect(templateProblem(DEFAULT_SLIP_TEMPLATE)).toBeNull();
    expect(DEFAULT_SLIP_TEMPLATE.rows.map((r) => r.key)).toEqual([...SLIP_ROW_KEYS]);
    expect(DEFAULT_SLIP_TEMPLATE.employee.fields.map((f) => f.key)).toEqual([...SLIP_EMPLOYEE_KEYS]);
    expect(DEFAULT_SLIP_TEMPLATE.employee.fields.filter((f) => !f.visible).map((f) => f.key)).toEqual(["payingEntity"]);
  });

  it("refuses values out of range, a blank title, a line listed twice, and a slip with no line at all — each in words", () => {
    const big = clone();
    big.header.fontSize = 60;
    expect(templateProblem(big)).toBe("The header font size must be from 14 to 30.");
    const empty = clone();
    empty.design.margin = Number.NaN;
    expect(templateProblem(empty)).toBe("The page margin must be from 24 to 72.");
    const blank = clone();
    blank.title.text = "   ";
    expect(templateProblem(blank)).toBe("The title can't be blank.");
    const twice = clone();
    twice.rows[1] = { ...twice.rows[0]! };
    expect(templateProblem(twice)).toBe("Each salary line must be listed once.");
    const none = clone();
    none.rows = none.rows.map((r) => ({ ...r, visible: false }));
    expect(templateProblem(none)).toBe("Show at least one salary line.");
    const lines = clone();
    lines.header.address = "1\n2\n3\n4\n5";
    expect(templateProblem(lines)).toBe("The address can have up to 4 lines.");
    expect(templateProblem({ ...clone(), extra: true })).toBeTruthy(); // nothing unknown is stored
  });

  it("refuses text a PDF can't print, naming the character; the rupee sign and Latin-1 are fine", () => {
    const t = clone();
    t.header.companyName = "जे एम टी";
    expect(templateProblem(t)).toBe("The company name has a character a PDF can't print: “ज”. Use Latin letters, digits and common punctuation.");
    t.header.companyName = "JMT Drive Solutions — Café ₹";
    expect(templateProblem(t)).toBeNull();
  });

  it("a logo must really be a PNG or JPEG, and not too big", () => {
    expect(decodeLogo(PNG)).toMatchObject({ ok: true, mime: "image/png" });
    const t = clone();
    t.header.logo = PNG;
    t.header.showLogo = true;
    expect(templateProblem(t)).toBeNull();
    t.header.logo = PNG.replace("image/png", "image/jpeg");
    expect(templateProblem(t)).toBe("The logo file isn't the image it says it is.");
    t.header.logo = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    expect(templateProblem(t)).toBe("The logo must be a PNG or JPEG image.");
    t.header.logo = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(301 * 1024)]).toString("base64")}`;
    expect(templateProblem(t)).toBe("The logo can be up to 300 KB.");
  });
});

describe("a stored version, made complete", () => {
  it("fills what an older version lacks, drops lines it doesn't know, and adds missing ones at the end", () => {
    const stored = { header: { companyName: "Legacy Creators" }, rows: [{ key: "netPayable", visible: true, label: "Take home" }, { key: "bonus", visible: true, label: "x" }, { key: "gross", visible: false, label: "" }] };
    const t = normalizeTemplate(stored);
    expect(templateProblem(t)).toBeNull();
    expect(t.header).toMatchObject({ companyName: "Legacy Creators", align: "left", fontSize: 22 });
    expect(t.rows.slice(0, 2)).toEqual([{ key: "netPayable", visible: true, label: "Take home" }, { key: "gross", visible: false, label: "" }]);
    expect(t.rows.map((r) => r.key).sort()).toEqual([...SLIP_ROW_KEYS].sort());
  });

  it("a section with a value it can't use falls back to that section's defaults; anything unreadable to the built-in template", () => {
    expect(normalizeTemplate({ design: { fontSize: 99 } }).design).toEqual(DEFAULT_SLIP_TEMPLATE.design);
    expect(normalizeTemplate(null)).toEqual(DEFAULT_SLIP_TEMPLATE);
    expect(normalizeTemplate("nonsense")).toEqual(DEFAULT_SLIP_TEMPLATE);
  });
});

describe("which version a slip uses", () => {
  const at = (iso: string) => new Date(iso);
  const v = (versionNo: number, iso: string, appliesToEarlier = false) => ({ versionNo, createdAt: at(iso), appliesToEarlier, settings: { ...clone(), title: { text: `Version ${versionNo}`, showPeriod: true } } });

  it("the newest version in force when the run was generated — a later save doesn't change an earlier slip", () => {
    const versions = [v(1, "2026-11-01T00:00:00Z"), v(2, "2026-11-25T00:00:00Z")];
    expect(resolveTemplate(versions, at("2026-11-23T10:00:00Z"))).toMatchObject({ versionNo: 1, template: { title: { text: "Version 1" } } });
    expect(resolveTemplate(versions, at("2026-11-26T10:00:00Z"))).toMatchObject({ versionNo: 2 });
  });

  it("a version saved for slips already generated too applies to every earlier slip; a later ordinary save to later slips only", () => {
    const versions = [v(1, "2026-11-01T00:00:00Z"), v(2, "2026-11-25T00:00:00Z", true), v(3, "2026-12-01T00:00:00Z")];
    expect(resolveTemplate(versions, at("2026-10-05T00:00:00Z")).versionNo).toBe(2);
    expect(resolveTemplate(versions, at("2026-11-23T00:00:00Z")).versionNo).toBe(2);
    expect(resolveTemplate(versions, at("2026-12-05T00:00:00Z")).versionNo).toBe(3);
  });

  it("before any version, and for a run older than every ordinary version, the built-in template", () => {
    expect(resolveTemplate([], at("2026-11-23T00:00:00Z"))).toEqual({ template: DEFAULT_SLIP_TEMPLATE, versionNo: null });
    expect(resolveTemplate([v(1, "2026-11-25T00:00:00Z")], at("2026-11-23T00:00:00Z"))).toEqual({ template: DEFAULT_SLIP_TEMPLATE, versionNo: null });
  });
});
