import { and, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { PeopleGrid } from "@/components/hr/admin/people-grid";
import { db } from "@/lib/db";
import { hrRecords } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { listPeople } from "@/lib/hr/admin/records";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const [people, onboarded] = await Promise.all([
    listPeople(),
    db.select({ id: hrRecords.employeeId }).from(hrRecords).where(and(eq(hrRecords.kind, "onboarding"), eq(hrRecords.status, "submitted"))),
  ]);
  const done = new Set(onboarded.map((r) => r.id));
  return (
    <HrPage title="HR Record" subtitle="Open anyone to work their whole file: letters, assets, policies, documents and exit.">
      <PeopleGrid
        people={people.map((p) => ({
          id: p.id,
          name: p.name,
          avatarUrl: p.avatarUrl,
          designation: p.designation,
          department: p.department,
          isActive: p.isActive,
          missing: !done.has(p.id) || !p.designation || !p.department,
        }))}
      />
    </HrPage>
  );
}
