import { asc, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { AddressBook } from "@/components/hr/admin/address-book";
import { db } from "@/lib/db";
import { hrContacts, hrRecords } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { listPeople } from "@/lib/hr/admin/records";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const [contacts, people, onboarding] = await Promise.all([
    db.select().from(hrContacts).where(eq(hrContacts.type, "resource")).orderBy(asc(hrContacts.personName)),
    listPeople(),
    db.select({ employeeId: hrRecords.employeeId, data: hrRecords.data }).from(hrRecords).where(eq(hrRecords.kind, "onboarding")),
  ]);
  // The number a person gave on their onboarding form wins over the one on their account.
  const personal = new Map(onboarding.map((r) => [r.employeeId, typeof r.data.phone === "string" ? r.data.phone : ""]));
  return (
    <HrPage title="Address Book" subtitle="Service resources and every employee's contact details.">
      <AddressBook
        contacts={contacts.map(({ id, type, companyName, personName, service, cellNo, alternateNo, email, notes, isArchived }) => ({ id, type, companyName, personName, service, cellNo, alternateNo, email, notes, isArchived }))}
        staff={people.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, designation: p.designation, department: p.department, phone: personal.get(p.id) || p.phone, email: p.email }))}
      />
    </HrPage>
  );
}
