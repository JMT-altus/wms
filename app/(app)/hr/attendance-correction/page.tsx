import { asc, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { AttendanceCorrectionPanel } from "@/components/hr/attendance-correction-panel";
import { requireModuleAccess } from "@/lib/auth/module-access";
import { db } from "@/lib/db";
import { employees } from "@/db/schema";
import { localDateString } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * HR → Attendance Correction. HR module access only (admins, or anyone granted
 * HR) — checked here for the page and again in every server action.
 */
export default async function AttendanceCorrectionPage() {
  await requireModuleAccess("hr");
  const people = await db
    .select({ id: employees.id, name: employees.name, email: employees.email })
    .from(employees)
    .where(eq(employees.isActive, true))
    .orderBy(asc(employees.name));

  return (
    <HrPage
      eyebrow="HR · Attendance"
      title="Attendance Correction"
      subtitle="Edit any day’s check-in or check-out; every correction needs a reason and is kept in the audit history."
    >
      <AttendanceCorrectionPanel people={people} currentMonth={localDateString("Asia/Kolkata").slice(0, 7)} />
    </HrPage>
  );
}
