import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { attendanceLogs, biometricDevices, biometricPins, biometricPunchEvents, employees } from "@/db/schema";
import { parseAttlog, type DevicePunch } from "./parse";
import { planPunch, type DayRows } from "./plan";

export const DEVICE_TIMEZONE = process.env.BIOMETRIC_DEVICE_TIMEZONE || "Asia/Kolkata";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Outcome = "recorded" | "unmatched_pin" | "inactive_employee" | "duplicate_tap" | "not_needed";

/** The registered, active machine with this serial number, or null. */
export async function findDevice(serial: string) {
  const [device] = await db
    .select()
    .from(biometricDevices)
    .where(and(eq(biometricDevices.serialNumber, serial.trim().toUpperCase()), eq(biometricDevices.isActive, true)));
  return device ?? null;
}

/** Save one batch of punches. A database error throws, so the machine keeps them and sends again. */
export async function ingestAttlog(deviceId: string, punches: DevicePunch[]) {
  const counts: Record<Outcome | "seen", number> = {
    recorded: 0, unmatched_pin: 0, inactive_employee: 0, duplicate_tap: 0, not_needed: 0, seen: 0,
  };
  await db.update(biometricDevices).set({ lastSeenAt: new Date() }).where(eq(biometricDevices.id, deviceId));
  for (const punch of punches) {
    const outcome = await db.transaction(async (tx) => {
      const [event] = await tx
        .insert(biometricPunchEvents)
        .values({
          deviceId,
          pin: punch.pin,
          punchedAt: punch.punchedAt,
          deviceStatus: punch.status,
          deviceVerify: punch.verify,
          outcome: "unmatched_pin",
        })
        .onConflictDoNothing()
        .returning({ id: biometricPunchEvents.id });
      if (!event) return "seen" as const;
      return applyEvent(tx, event.id, deviceId, punch.pin, punch.punchedAt);
    });
    counts[outcome]++;
  }
  return counts;
}

/** Match the PIN to a person and write their attendance; stores the outcome on the event. */
async function applyEvent(tx: Tx, eventId: string, deviceId: string, pin: string, at: Date): Promise<Outcome> {
  const [link] = await tx
    .select({ employeeId: biometricPins.employeeId })
    .from(biometricPins)
    .where(and(eq(biometricPins.deviceId, deviceId), eq(biometricPins.pin, pin)));
  if (!link) return "unmatched_pin";

  // Locks the person, so two punches can't decide the same day at once.
  const [person] = await tx
    .select({ id: employees.id, isActive: employees.isActive, timezone: employees.timezone })
    .from(employees)
    .where(eq(employees.id, link.employeeId))
    .for("update");
  if (!person) return "unmatched_pin";

  let outcome: Outcome = "inactive_employee";
  if (person.isActive) outcome = await writeDay(tx, person.id, person.timezone || "Asia/Kolkata", at);
  await tx
    .update(biometricPunchEvents)
    .set({ employeeId: person.id, outcome })
    .where(eq(biometricPunchEvents.id, eventId));
  return outcome;
}

async function writeDay(tx: Tx, employeeId: string, tz: string, at: Date): Promise<Outcome> {
  const logDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const rows = await tx
    .select({ kind: attendanceLogs.kind, loggedAt: attendanceLogs.loggedAt, source: attendanceLogs.source })
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, employeeId), eq(attendanceLogs.logDate, logDate)));
  const day: DayRows = {};
  for (const r of rows) day[r.kind] = { loggedAt: r.loggedAt, source: r.source };

  const { outcome, set } = planPunch(day, at);
  for (const kind of ["in", "out"] as const) {
    const loggedAt = set[kind];
    if (!loggedAt) continue;
    await tx
      .insert(attendanceLogs)
      .values({ employeeId, logDate, kind, loggedAt, source: "device", verifyMethod: "device", note: "Biometric machine" })
      .onConflictDoUpdate({
        target: [attendanceLogs.employeeId, attendanceLogs.logDate, attendanceLogs.kind],
        set: { loggedAt },
        setWhere: sql`${attendanceLogs.source} = 'device'`,
      });
  }
  return outcome;
}

/** Tie a PIN to an employee and record the punches that were waiting for it. */
export async function linkPin(deviceId: string, pin: string, employeeId: string) {
  return db.transaction(async (tx) => {
    await tx
      .insert(biometricPins)
      .values({ deviceId, pin, employeeId })
      .onConflictDoUpdate({ target: [biometricPins.deviceId, biometricPins.pin], set: { employeeId } });
    const waiting = await tx
      .select({ id: biometricPunchEvents.id, punchedAt: biometricPunchEvents.punchedAt })
      .from(biometricPunchEvents)
      .where(
        and(
          eq(biometricPunchEvents.deviceId, deviceId),
          eq(biometricPunchEvents.pin, pin),
          eq(biometricPunchEvents.outcome, "unmatched_pin"),
          sql`${biometricPunchEvents.punchedAt} > now() - interval '14 days'`,
        ),
      )
      .orderBy(biometricPunchEvents.punchedAt);
    for (const e of waiting) await applyEvent(tx, e.id, deviceId, pin, e.punchedAt);
    return waiting.length;
  });
}

export { parseAttlog };
