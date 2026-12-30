/** HR → Post-Interview letters. `num` is the company's own numbering. */
export const POST_INTERVIEW_BASE = "/hr/post-interview";

export const POST_INTERVIEW_SECTIONS = [
  { slug: "selection-letter", label: "Selection Letter", num: "1A" },
  { slug: "rejection-letter", label: "Rejection Letter", num: "1B" },
  { slug: "assignment-needed", label: "Assignment Needed", num: "1C" },
  { slug: "next-round", label: "Next Round of Interview", num: "1D" },
  { slug: "pre-employment-training", label: "Pre Employment Training Letter", num: "1E" },
] as const;

export const postInterviewHref = (slug: string) => `${POST_INTERVIEW_BASE}/${slug}`;

export const findPostInterviewSection = (slug: string) => POST_INTERVIEW_SECTIONS.find((s) => s.slug === slug) ?? null;
