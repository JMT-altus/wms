import { isNotNull } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { BackupTable } from "@/components/hr/admin/backup-table";
import { db } from "@/lib/db";
import { hrRecords } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { listPeople } from "@/lib/hr/admin/records";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const [people, records] = await Promise.all([listPeople(), db.select({ id: hrRecords.employeeId }).from(hrRecords).where(isNotNull(hrRecords.employeeId))]);
  const counts = new Map<string, number>();
  for (const r of records) counts.set(r.id!, (counts.get(r.id!) ?? 0) + 1);
  return (
    <HrPage eyebrow="HR Records" title="Records Backup" subtitle="Download everything on file for a person in one ZIP: each filled form and letter as a PDF, plus their documents.">
      <BackupTable people={people.map((p) => ({ id: p.id, name: p.name, email: p.email, department: p.department, isActive: p.isActive, records: counts.get(p.id) ?? 0 }))} />
    </HrPage>
  );
}
