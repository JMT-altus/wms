"use client";

import * as React from "react";
import { Search } from "lucide-react";
import type { DashboardRow } from "@/lib/queries/attendance-status";
import { EmployeeDetailDialog } from "./employee-detail";
import { EmployeeAvatar } from "@/components/hr/admin/person-avatar";

export function AttendanceDashboardTable({
  rows,
  year,
  month,
}: {
  rows: DashboardRow[];
  year: number;
  month: number;
}) {
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<{
    id: string;
    name: string;
  } | null>(null);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(q));
  }, [rows, query]);

  return (
    <section
      className="rounded-2xl border border-[#E1E6EB] bg-white p-4 max-md:p-3"
      style={{ boxShadow: "0 1px 2px rgba(26, 55, 72, 0.05), 0 16px 32px -24px rgba(26, 55, 72, 0.35)" }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-[320px]">
          <Search
            size={14}
            strokeWidth={2.2}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#93A4B8] pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by employee…"
            aria-label="Search employees"
            className="h-9 w-full rounded-lg border border-[#D7DFE7] bg-white pl-8 pr-3 text-[13px] text-[#012143] placeholder:text-[#93A4B8] outline-none transition-[border-color,box-shadow] hover:border-[#C0CAD5] focus:border-[#0076D9] focus:ring-[3px] focus:ring-[#0076D9]/15"
          />
        </div>
        <span className="rounded-full bg-[#EEF2F6] px-2.5 py-1 text-[12px] font-semibold text-[#455569] tabular-nums">
          {filtered.length} {filtered.length === 1 ? "person" : "people"}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center font-semibold text-ink-subtle" style={{ fontSize: 14 }}>
          {rows.length === 0
            ? "No active employees for this month."
            : "No employees match your search."}
        </p>
      ) : (
        // Scrolls sideways inside its own frame on narrow screens; the Employee column stays pinned while it does.
        <div className="table-scroll overflow-x-auto rounded-xl border border-[#E1E6EB]">
          <table className="att-report-table w-full border-collapse min-w-[1080px]">
            <thead>
              <tr style={{ background: "#F5F8FC" }}>
                <Th>Employee</Th>
                <Th align="right">Present</Th>
                <Th align="right">Absent</Th>
                <Th align="right">Half-Day</Th>
                <Th align="right">Late</Th>
                <Th align="right">Left-Early</Th>
                <Th align="right">Late-Waived</Th>
                <Th align="right">Weekly-Off</Th>
                <Th align="right">Holiday</Th>
                <Th align="right" hint="Holiday Present">HP</Th>
                <Th align="right">Paid Leave</Th>
                <Th align="right">Unpaid Leave</Th>
                <Th align="right">Comp-Off</Th>
                <Th align="right">Payable Days</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => {
                const s = r.summary;
                return (
                  <tr
                    key={r.employeeId}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelected({ id: r.employeeId, name: r.name })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelected({ id: r.employeeId, name: r.name });
                      }
                    }}
                    data-row-index={i}
                    className="group cursor-pointer border-t border-[#E9EFF5] bg-white outline-none transition-colors hover:bg-[#F7FAFE] focus-visible:bg-[#ECF4FE]"
                  >
                    <td
                      className="sticky left-0 z-[1] whitespace-nowrap bg-white px-3 py-2 font-semibold text-[#012143] transition-colors group-hover:bg-[#F7FAFE] group-focus-visible:bg-[#ECF4FE]"
                      style={{ fontSize: 13 }}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="max-sm:hidden"><EmployeeAvatar name={r.name} url={null} size="sm" /></span>
                        <span>
                          {r.name}
                          <span className="block text-[11.5px] font-medium text-[#576C84] sm:hidden">{`Payable ${s.payableDays} d`}</span>
                        </span>
                      </span>
                    </td>
                    <Td align="right">{s.present}</Td>
                    <Td align="right">{s.absent}</Td>
                    <Td align="right">{s.halfDay}</Td>
                    <Td
                      align="right"
                      style={s.late > 0 ? { color: "var(--color-red-deep)" } : undefined}
                    >
                      {s.late}
                    </Td>
                    <Td align="right">{s.leftEarly}</Td>
                    <Td
                      align="right"
                      style={
                        s.lateWaived > 0 ? { color: "var(--color-amber-deep)" } : undefined
                      }
                    >
                      {s.lateWaived}
                    </Td>
                    <Td align="right">{s.weeklyOff}</Td>
                    <Td align="right">{s.holiday}</Td>
                    <Td
                      align="right"
                      style={
                        s.holidayPresent > 0 ? { color: "var(--color-green-deep)" } : undefined
                      }
                    >
                      {s.holidayPresent}
                    </Td>
                    <Td
                      align="right"
                      style={
                        s.paidLeave > 0 ? { color: "var(--color-blue-deep)" } : undefined
                      }
                    >
                      {s.paidLeave}
                    </Td>
                    <Td align="right">{s.unpaidLeave}</Td>
                    <Td
                      align="right"
                      style={
                        s.compOff > 0 ? { color: "var(--color-teal-deep)" } : undefined
                      }
                    >
                      {s.compOff}
                    </Td>
                    <td
                      className="px-3 py-2 text-right font-bold text-[#012143] tabular-nums whitespace-nowrap"
                      style={{ fontSize: 13, background: "rgba(0,118,217,0.04)" }}
                    >
                      {s.payableDays}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <EmployeeDetailDialog
        open={selected !== null}
        onOpenChange={(o) => {
          if (!o) setSelected(null);
        }}
        employeeId={selected?.id ?? null}
        employeeName={selected?.name ?? ""}
        year={year}
        month={month}
      />
    </section>
  );
}

function Th({
  children,
  align = "left",
  hint,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  hint?: string;
}) {
  return (
    <th
      className="px-3 py-2.5 font-semibold text-[#314155] whitespace-nowrap first:sticky first:left-0 first:z-[2] first:bg-[#F5F8FC]"
      style={{ fontSize: 12, textAlign: align, borderBottom: "1px solid #E1E6EB" }}
      title={hint}
    >
      <span className="inline-flex items-center gap-1">
        {children}
        {hint && (
          <span
            className="rounded px-1 py-px text-[9.5px] font-semibold"
            style={{ background: "#E8EEF4", color: "#62758A" }}
          >
            {hint}
          </span>
        )}
      </span>
    </th>
  );
}

function Td({
  children,
  align = "left",
  style,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  style?: React.CSSProperties;
}) {
  return (
    <td
      className="px-3 py-2 font-medium text-[#314155] tabular-nums whitespace-nowrap"
      style={{ fontSize: 13, textAlign: align, ...style }}
    >
      {children}
    </td>
  );
}
