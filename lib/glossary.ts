/** The words this system uses, as its own screens and rules use them. Shown on /glossary. */

export const GLOSSARY_AREAS = ["Work", "People & HR", "Attendance", "Salary", "Sales & Collections"] as const;
export type GlossaryArea = (typeof GLOSSARY_AREAS)[number];

export interface GlossaryTerm {
  term: string;
  area: GlossaryArea;
  meaning: string;
}

const t = (term: string, area: GlossaryArea, meaning: string): GlossaryTerm => ({ term, area, meaning });

export const GLOSSARY: GlossaryTerm[] = [
  t("WMS", "Work", "The work dashboard: tasks, weekly goals and the daily loop."),
  t("Task", "Work", "One piece of work given to a person, tracked until it is finished."),
  t("Kanban", "Work", "A board view of tasks, with one column for each stage of work."),
  t("Weekly Goals", "Work", "The planner for what you intend to finish in a given week."),
  t("Archive", "Work", "Where finished or retired tasks are kept, out of the active lists. Admins only."),
  t("Module", "Work", "One area of the system, such as WMS, Employees or Training, each with its own menu."),
  t("Hub", "Work", "The launcher page with a tile for each module you can open."),

  t("Employee record", "People & HR", "Everything HR keeps about one person, gathered in one place."),
  t("Directory", "People & HR", "The list of people in the organisation and how to reach them."),
  t("Onboarding", "People & HR", "The joining steps and documents a new employee completes."),
  t("Induction", "People & HR", "The introduction that gets a new joiner familiar with the organisation."),
  t("Declaration", "People & HR", "A form in which an employee confirms information or agreement in writing."),
  t("Appraisal", "People & HR", "A review of an employee's performance, which can lead to an appraisal letter."),
  t("KPI", "People & HR", "Key performance indicator: a measure used to judge how well work is going."),
  t("Scorecard", "People & HR", "A person's measures and ratings shown together."),
  t("Help Desk", "People & HR", "Where you raise a question or request with HR and follow it as a ticket."),
  t("Policy", "People & HR", "A written rule of the organisation, published for employees to read."),
  t("Asset Register", "People & HR", "The record of company equipment and who holds it."),
  t("Handover", "People & HR", "Passing on work and company property before leaving."),
  t("Exit interview", "People & HR", "A conversation recorded when an employee leaves."),
  t("Letter Studio", "People & HR", "The tool for preparing appointment and other employment letters."),

  t("DCC", "Attendance", "The daily compliance checklist: the items each person marks off every day."),
  t("Punch", "Attendance", "A recorded check-in or check-out time."),
  t("Half day", "Attendance", "A working day graded as half, which counts as half a payable day."),
  t("Late mark", "Attendance", "A late arrival. Every third un-waived late in a month costs half a day of pay."),
  t("Waiver", "Attendance", "HR's decision to forgive a day. A waived working day counts as one payable day."),
  t("Weekly off", "Attendance", "A regular non-working day."),
  t("Attendance import", "Attendance", "Bringing punch data into the system from an uploaded file."),
  t("Leave approval", "Attendance", "An approver's yes or no to a leave request."),

  t("CTC profile", "Salary", "Cost to company: the agreed pay details that salary is calculated from."),
  t("Salary run", "Salary", "The generated salary calculation for one employee for one month."),
  t("Payable days", "Salary", "The days of the month that count towards pay, worked out from attendance."),
  t("Gross pay", "Salary", "The per-day rate multiplied by payable days, less any late deduction days."),
  t("Net pay", "Salary", "Gross pay less professional tax, TDS and advances, plus any balance carried in."),
  t("PT", "Salary", "Professional tax: a state tax deducted from salary."),
  t("TDS", "Salary", "Tax deducted at source: income tax withheld from salary."),
  t("Advance", "Salary", "Money paid ahead of salary and later deducted from it."),
  t("Salary slip", "Salary", "The statement showing one month's earnings, deductions and net pay."),
  t("Reimbursement", "Salary", "Money paid back to you for an expense you covered for work."),

  t("Incentive", "Sales & Collections", "Extra pay earned from sales, shown after calculation and approval."),
  t("Outstanding", "Sales & Collections", "Money customers still owe."),
  t("Collection Tracker", "Sales & Collections", "Company-by-company follow-ups on money to be collected."),
  t("Collection Master", "Sales & Collections", "The settings that decide whose scorecard the Collection Tracker shows."),
  t("Sales Coordinator", "Sales & Collections", "The person assigned to coordinate a company's sales account."),
  t("KYC", "Sales & Collections", "Know your customer: the identity and business details held about a client."),
  t("Tally import", "Sales & Collections", "Bringing records across from the Tally accounting software."),
];

/** Terms in A–Z order. */
export const sortedGlossary = (): GlossaryTerm[] => [...GLOSSARY].sort((a, b) => a.term.localeCompare(b.term));

/** Matches the search words against the term and its meaning, within an area when one is chosen. */
export function filterGlossary(terms: GlossaryTerm[], query: string, area: GlossaryArea | null): GlossaryTerm[] {
  const q = query.trim().toLowerCase();
  return terms.filter((e) => (!area || e.area === area) && (!q || `${e.term} ${e.meaning}`.toLowerCase().includes(q)));
}
