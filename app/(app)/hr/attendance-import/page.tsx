import { asc, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { AttendanceImportShell } from "@/components/hr/attendance-import-shell";
import { AttendanceImportHistory } from "@/components/hr/attendance-import-history";
import { listImportBatches } from "./actions";
import { requireAdmin } from "@/lib/auth/current";
import { db } from "@/lib/db";
import { employees } from "@/db/schema";

export const dynamic = "force-dynamic";

/**
 * HR → Attendance Import. Admin only (enforced again in the server actions).
 * The page only supplies the active employees the admin can map people to.
 */
export default async function AttendanceImportPage() {
  await requireAdmin();
  const people = await db
    .select({ id: employees.id, name: employees.name, email: employees.email })
    .from(employees)
    .where(eq(employees.isActive, true))
    .orderBy(asc(employees.name));

  const history = await listImportBatches();

  return (
    <HrPage
      eyebrow="HR · Attendance"
      title="Attendance Bulk Upload"
      subtitle="Load in and out times for many employees from the biometric report. Existing punches are never overwritten."
    >
      <AttendanceImportShell people={people} />
      <AttendanceImportHistory batches={history.ok ? history.batches : []} />
    </HrPage>
  );
}
