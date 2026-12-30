import { asc } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { DirectoryView } from "@/components/hr/admin/directory-view";
import { db } from "@/lib/db";
import { hrContacts } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { listPeople } from "@/lib/hr/admin/records";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const [contacts, people] = await Promise.all([db.select().from(hrContacts).orderBy(asc(hrContacts.personName)), listPeople()]);
  return (
    <HrPage title="Directory" subtitle="Vendors, HR consultants and employees in one place.">
      <DirectoryView
        contacts={contacts.map(({ id, type, companyName, personName, service, cellNo, alternateNo, email, notes, isArchived }) => ({ id, type, companyName, personName, service, cellNo, alternateNo, email, notes, isArchived }))}
        staff={people.filter((p) => p.isActive).map(({ id, name, department, designation, phone, email }) => ({ id, name, department, designation, phone, email }))}
      />
    </HrPage>
  );
}
