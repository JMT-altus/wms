import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/auth/status — whether the browser is still signed in (app/api/auth/status/route.ts). The session is mocked.
const h = vi.hoisted(() => ({ me: null as null | { id: string; isActive: boolean }, fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => {
    if (h.fail) throw new Error("connection lost");
    return h.me;
  },
}));

import { GET } from "@/app/api/auth/status/route";

beforeEach(() => {
  h.me = null;
  h.fail = false;
});

describe("/api/auth/status", () => {
  it("200 when signed in; 401 when the session names nobody, or someone deactivated", async () => {
    h.me = { id: "e1", isActive: true };
    let res = await GET();
    expect([res.status, await res.json(), res.headers.get("cache-control")]).toEqual([200, { signedIn: true }, "no-store"]);
    h.me = null;
    res = await GET();
    expect([res.status, await res.json()]).toEqual([401, { signedIn: false }]);
    h.me = { id: "e1", isActive: false };
    expect((await GET()).status).toBe(401);
  });

  it("503 — never 'signed out' — when the database can't tell", async () => {
    h.fail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET();
    expect([res.status, await res.json()]).toEqual([503, { signedIn: null }]);
    err.mockRestore();
  });

  it("is not public: the middleware checks and refreshes the session before it answers", () => {
    const mw = readFileSync(resolve(__dirname, "../../middleware.ts"), "utf8");
    const publicApi = mw.slice(mw.indexOf("const PUBLIC_API"), mw.indexOf("];", mw.indexOf("const PUBLIC_API")));
    expect(publicApi).not.toMatch(/\/api\/auth\/status|"\/api\/auth"|"\/api\/auth\/"/);
  });
});
