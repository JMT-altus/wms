/** HR → Pre-Interview, in the order listed. */
export const PRE_INTERVIEW_BASE = "/hr/pre-interview";

export const PRE_INTERVIEW_SECTIONS = [
  { slug: "interview-form", label: "Candidate Interview Form" },
  { slug: "evaluation", label: "Candidate Evaluation Checklist" },
  { slug: "management-assessment", label: "Management Assessment" },
  { slug: "analytics", label: "Hiring Analytics" },
  { slug: "selected", label: "Selected Candidates" },
  { slug: "rejected", label: "Rejected Candidates" },
] as const;

export const preInterviewHref = (slug: string) => `${PRE_INTERVIEW_BASE}/${slug}`;
