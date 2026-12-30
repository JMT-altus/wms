import { describe, it, expect } from "vitest";
import { accentVars, resolveAccent, DEFAULT_ACCENT } from "@/lib/appearance";

describe("accentVars", () => {
  it("reproduces the exact brand tokens for a blue accent", () => {
    const v = accentVars("#2862F9");
    expect(v["--user-accent"]).toBe("#2862f9");
    expect(v["--color-altus-red"]).toBe("#2862f9");
    expect(v["--color-altus-red-deep"]).toBe("#1e49ba");
    expect(v["--vp-cyan"]).toBe("40 98 249");
    expect(v["--vp-cyan-deep"]).toBe("30 73 186");
    expect(v["--vp-cyan-tint"]).toBe("rgba(40, 98, 249, 0.08)");
  });

  it("re-tints for a custom blue accent", () => {
    const v = accentVars("#009AC5");
    expect(v["--color-altus-red"]).toBe("#009ac5");
    expect(v["--vp-cyan"]).toBe("0 154 197");
    // deep is a darker shade of the same hue
    expect(v["--vp-cyan-deep"]).toBe("0 115 147");
  });

  it("ignores a saved accent that is not blue, so the theme stays blue", () => {
    expect(accentVars("#E10600")).toEqual({});
    expect(accentVars("#16A34A")).toEqual({});
  });

  it("returns {} for invalid hex", () => {
    expect(accentVars("nope")).toEqual({});
    expect(accentVars("#FFF")).toEqual({});
  });
});

describe("resolveAccent", () => {
  it("falls back to default for null/invalid", () => {
    expect(resolveAccent(null)).toBe(DEFAULT_ACCENT);
    expect(resolveAccent("#ZZZ")).toBe(DEFAULT_ACCENT);
  });
  it("keeps a valid hex", () => {
    expect(resolveAccent("#006ECA")).toBe("#006ECA");
  });
});
