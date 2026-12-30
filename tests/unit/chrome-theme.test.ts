import { describe, expect, it } from "vitest";
import { isLightChrome } from "@/lib/chrome-theme";

describe("isLightChrome", () => {
  it("is on for every module — one white-and-blue panel across the app", () => {
    for (const p of ["/", "/tasks", "/attendance", "/salary", "/hr/policies", "/incentive", "/outstanding", "/training", "/collection", "/forms/client-kyc", "/admin/users", "/master-setup", "/masters/clients", "/project-plan", "/targets/annual"]) {
      expect(isLightChrome(p), p).toBe(true);
    }
  });
  it("is off for an unknown path", () => {
    expect(isLightChrome(null)).toBe(false);
  });
});
