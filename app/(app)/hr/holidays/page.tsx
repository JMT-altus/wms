import { notFound } from "next/navigation";
import { HrPage } from "@/components/hr/page-shell";
import { HolidayCalendar } from "@/components/hr/admin/holiday-calendar";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { listHolidays } from "@/lib/queries/holidays";
import { todayYmd } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const [canManage, rows] = await Promise.all([canManageHr(me), listHolidays()]);
  return (
    <HrPage title="Holiday List" subtitle="The firm's holidays, month by month.">
      <HolidayCalendar
        canManage={canManage}
        today={todayYmd()}
        holidays={rows.filter((h) => h.isActive).map((h) => ({ id: h.id, date: h.holidayDate, label: h.label, optional: h.isOptional }))}
      />
    </HrPage>
  );
}
