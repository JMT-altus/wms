export const TICKET_CATEGORIES = [
  "Payroll & Salary",
  "Leave & Attendance",
  "Reimbursement",
  "IT & Access",
  "Facilities",
  "Documents & Letters",
  "Policy Question",
  "Grievance (Confidential)",
  "Other",
] as const;

export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type TicketStatus = "new" | "with_hr" | "waiting_employee" | "resolved";

export const MAX_TICKET_FILES = 8;

export const PRIORITY_LABEL: Record<TicketPriority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };

/** The requester never sees "New": to them it is already with HR. */
export function statusLabel(status: TicketStatus, asManager: boolean): string {
  if (status === "resolved") return "Resolved";
  if (status === "waiting_employee") return "Waiting on Employee";
  return status === "new" && asManager ? "New" : "With HR";
}

/** Where a reply leaves the ticket: an employee's answer hands it back to HR (and reopens a resolved one). */
export function statusAfterReply(status: TicketStatus, fromRequester: boolean): TicketStatus {
  if (fromRequester) return status === "new" ? "new" : "with_hr";
  return status === "new" ? "with_hr" : status;
}
