// Manage the attendance machine. Writes to the database in .env.local — check which one that is first.
//
//   pnpm tsx --env-file=.env.local scripts/biometric.ts register <SERIAL> "Main door"
//   pnpm tsx --env-file=.env.local scripts/biometric.ts recent <SERIAL>
//   pnpm tsx --env-file=.env.local scripts/biometric.ts link <SERIAL> <PIN> <employee email>
import { desc, eq, sql } from "drizzle-orm";
import { db } from "../lib/db";
import { biometricDevices, biometricPunchEvents, employees } from "../db/schema";
import { findDevice, linkPin } from "../lib/biometric/service";

const [command, serial, a, b] = process.argv.slice(2);

async function main() {
  if (command === "register" && serial && a) {
    await db.insert(biometricDevices).values({ serialNumber: serial.trim().toUpperCase(), name: a });
    console.log("Registered.");
    return;
  }
  const device = serial ? await findDevice(serial) : null;
  if (!device) throw new Error("Unknown serial. Use: register <SERIAL> <name> | recent <SERIAL> | link <SERIAL> <PIN> <email>");

  if (command === "recent") {
    console.table(
      await db
        .select({ pin: biometricPunchEvents.pin, employee: employees.name, outcome: biometricPunchEvents.outcome, punchedAt: biometricPunchEvents.punchedAt })
        .from(biometricPunchEvents)
        .leftJoin(employees, eq(employees.id, biometricPunchEvents.employeeId))
        .where(eq(biometricPunchEvents.deviceId, device.id))
        .orderBy(desc(biometricPunchEvents.receivedAt))
        .limit(30),
    );
    return;
  }
  if (command === "link" && a && b) {
    const [person] = await db.select({ id: employees.id }).from(employees).where(sql`lower(${employees.email}) = ${b.toLowerCase()}`);
    if (!person) throw new Error("No employee with that email.");
    console.log(`Linked. Waiting punches processed: ${await linkPin(device.id, a, person.id)}`);
    return;
  }
  throw new Error("Unknown command.");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
