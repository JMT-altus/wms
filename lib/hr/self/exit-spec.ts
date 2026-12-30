import type { FieldSpec, FormSpec } from "@/lib/hr/forms/types";

const RATING5 = ["Excellent", "Good", "Average", "Fair", "Poor"] as const;
const AGREE = ["Yes", "Somewhat", "No"] as const;
export const MATRIX_SCALE = ["Poor", "Average", "Good", "Very Good", "Excellent"] as const;
export const MATRIX_ROWS = [
  { key: "r_environment", label: "Work environment & culture" },
  { key: "r_compensation", label: "Compensation & benefits" },
  { key: "r_growth", label: "Career growth opportunities" },
  { key: "r_communication", label: "Communication within the organization" },
  { key: "r_overall", label: "Overall experience at the Firm" },
] as const;

export interface Question {
  key: string;
  text: string;
  options?: readonly string[];
  /** Has a free-text box (the answer itself when there are no options, else "Comments"). */
  comment: boolean;
  placeholder?: string;
}

export const QUESTIONS: readonly Question[] = [
  { key: "q1", text: "What is your primary reason for leaving the Firm? (e.g. better compensation, career growth, relocation, work environment)", comment: true },
  { key: "q2", text: "Did your role and responsibilities align with your expectations when you joined?", options: ["Yes completely", "Somewhat", "No"], comment: true },
  { key: "q3", text: "How would you rate your relationship with your immediate manager?", options: RATING5, comment: true },
  { key: "q4", text: "How would you rate your overall experience with the Management team?", options: RATING5, comment: true },
  { key: "q5", text: "Do you feel you received adequate training, tools, and support to do your job effectively?", options: AGREE, comment: true },
  { key: "q6", text: "What did you like most about working at the Firm?", comment: true },
  { key: "q7", text: "If there is one thing you could change about the Firm or your team, what would it be?", comment: true },
  { key: "q8", text: "Would you recommend the Firm as a good place to work to a friend?", options: AGREE, comment: false },
  { key: "q9", text: "Any suggestions for the Firm?", comment: true },
];

/** Questions 11 and 12, after the rating matrix (question 10). */
export const AFTER_MATRIX: readonly Question[] = [
  { key: "q11", text: "Work environment & culture - in your own words", comment: true, placeholder: "Write a few words about the work environment & culture..." },
  { key: "q12", text: "Infrastructure Feedback", comment: true, placeholder: "Tell us about the office infrastructure - workspace, equipment, tools, connectivity..." },
];

const f = (key: string, label: string, type: FieldSpec["type"] = "text", extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type, ...extra });

export const INTERVIEW_SPEC: FormSpec = {
  sections: [
    {
      id: "interview",
      title: "Director Exit Interview",
      fields: [
        f("designation", "Designation"),
        f("manager_name", "Manager Name"),
        f("interview_date", "Date of Exit Interview", "date"),
        ...[...QUESTIONS, ...AFTER_MATRIX].flatMap((q) => [
          ...(q.options ? [f(q.key, q.text, "pills", { options: q.options })] : []),
          ...(q.comment ? [f(`${q.key}_text`, q.text, "textarea")] : []),
        ]),
        ...MATRIX_ROWS.map((r) => f(r.key, r.label, "pills", { options: MATRIX_SCALE })),
        f("employee_sign", "Employee Signature (name)"),
        f("employee_sign_date", "Date", "date"),
        f("hr_sign", "HR Representative Signature (name)"),
        f("hr_sign_date", "Date", "date"),
      ],
    },
  ],
};

/** Annexure A. The reference does not show the checklist items, so these are a standard set. */
const CLEARANCE = [
  {
    id: "rm",
    title: "Reporting Manager clearance",
    items: ["Handover of ongoing work and pending tasks", "Documents and files handed over", "Client and vendor contacts transferred", "Knowledge transfer to successor completed"],
  },
  {
    id: "it",
    title: "IT clearance",
    items: ["Laptop / desktop returned", "Phone, SIM and accessories returned", "Email account deactivation or forwarding", "System, software and shared drive access revoked", "Passwords and licences handed over"],
  },
  {
    id: "hr",
    title: "HR clearance",
    items: ["ID card and access card returned", "Office keys and other company property returned", "Leave balance and attendance reconciled", "Advances, loans and reimbursements settled", "Exit interview completed"],
  },
] as const;

export const HANDOVER_SPEC: FormSpec = {
  sections: [
    {
      id: "details",
      title: "Separation details",
      fields: [
        f("last_working_day", "Last Working Day", "date", { required: true }),
        f("handover_to", "Handover To", "text", { required: true }),
      ],
    },
    ...CLEARANCE.map((c) => ({
      id: c.id,
      title: c.title,
      fields: [
        ...c.items.map((label, i) => f(`${c.id}_${i}`, label, "pills", { required: true, wide: true, options: ["Done", "Pending", "Not applicable"] })),
        f(`${c.id}_remarks`, "Remarks", "textarea"),
        f(`${c.id}_sign`, "Sign-off (name)", "text", { required: true }),
        f(`${c.id}_sign_date`, "Sign-off date", "date", { required: true }),
      ],
    })),
  ],
};

/** Items still marked Pending block submission: full and final settlement waits for them. */
export function pendingItems(values: Record<string, unknown>): string[] {
  return HANDOVER_SPEC.sections.flatMap((s) => s.fields.filter((x) => values[x.key] === "Pending").map((x) => x.label));
}
