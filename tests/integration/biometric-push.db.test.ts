import { beforeAll, describe, expect, it, vi } from "vitest";

// The machine's requests against an in-memory PGlite database built from db/schema.ts. @/lib/db is that database.
const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db;
  },
}));

import * as schema from "@/db/schema";
import { POST } from "@/app/iclock/[...path]/route";
import { linkPin } from "@/lib/biometric/service";
import { createTestDb } from "./_pglite";

let made: Awaited<ReturnType<typeof createTestDb>>;
let deviceId = "";
let employeeId = "";

const push = (body: string, serial = "K20TEST", path = "cdata.aspx") =>
  POST(new Request(`http://x/iclock/${path}?SN=${serial}&table=ATTLOG`, { method: "POST", body }), {
    params: Promise.resolve({ path: [path] }),
  });
const day = async () =>
  (await made.pg.query<{ kind: string; t: string; source: string }>(
    "select kind, to_char(logged_at at time zone 'Asia/Kolkata', 'HH24:MI') as t, source from attendance_logs order by kind",
  )).rows;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() - 86_400_000));
const line = (hhmm: string, pin = "4") => `${pin}\t${today} ${hhmm}:00\t0\t1`;

beforeAll(async () => {
  made = await createTestDb({
    employees: schema.employees,
    attendanceLogs: schema.attendanceLogs,
    biometricDevices: schema.biometricDevices,
    biometricPins: schema.biometricPins,
    biometricPunchEvents: schema.biometricPunchEvents,
  });
  h.db = made.db;
  const [d] = await made.db.insert(schema.biometricDevices).values({ serialNumber: "K20TEST", name: "Door" }).returning();
  const [e] = await made.db
    .insert(schema.employees)
    .values({ name: "Asha", email: "asha@example.test", role: "both", timezone: "Asia/Kolkata" } as typeof schema.employees.$inferInsert)
    .returning();
  deviceId = d!.id;
  employeeId = e!.id;
});

describe("machine push", () => {
  it("refuses an unregistered serial", async () => {
    expect((await push(line("09:00"), "NOPE")).status).toBe(403);
  });
  it("keeps an unmatched punch and records it once the PIN is linked", async () => {
    expect((await push(line("09:00"))).status).toBe(200);
    expect(await day()).toEqual([]);
    expect(await linkPin(deviceId, "4", employeeId)).toBe(1);
    expect(await day()).toEqual([{ kind: "in", t: "09:00", source: "device" }]);
  });
  it("first in, last out, and a resend changes nothing", async () => {
    await push([line("13:00"), line("18:00")].join("\n"));
    expect((await push(line("13:00"))).status).toBe(200);
    expect(await day()).toEqual([
      { kind: "in", t: "09:00", source: "device" },
      { kind: "out", t: "18:00", source: "device" },
    ]);
    const n = await made.pg.query<{ n: number }>("select count(*)::int as n from biometric_punch_events");
    expect(n.rows[0]!.n).toBe(3);
  });
});
