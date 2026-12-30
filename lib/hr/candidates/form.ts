import type { FieldSpec, FormSpec } from "@/lib/hr/forms/types";
import { todayYmd } from "@/lib/dates";

const t = (key: string, label: string, required = true, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: "text", required, ...extra });
const yn = (key: string, label: string, required = true, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: "yesno", required, ...extra });
const date = (key: string, label: string, required = true, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: "date", required, ...extra });
const sel = (key: string, label: string, options: readonly string[], required = true): FieldSpec => ({ key, label, type: "select", options, required });

/** Whole years, months between two yyyy-mm-dd dates, or "—". */
export function spanBetween(from: string | undefined, to: string | undefined): string {
  if (!from || !to || to < from) return "—";
  const [y1, m1, d1] = from.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = to.split("-").map(Number) as [number, number, number];
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  return `${Math.floor(months / 12)} yr ${months % 12} mo`;
}

export function ageOn(dob: string | undefined, today: string): string {
  if (!dob || dob > today) return "—";
  const age = Number(today.slice(0, 4)) - Number(dob.slice(0, 4)) - (today.slice(5) < dob.slice(5) ? 1 : 0);
  return String(age);
}

const amount = (v: string | undefined) => Number((v ?? "").replace(/[^0-9.]/g, "")) || 0;

export const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;

export const FUNCTIONS = ["Sales", "Marketing", "Operations", "Accounts and Finance", "Human Resources", "Technology", "Design", "Customer Support", "Administration", "Other"] as const;
export const SOURCES = ["Friend or Relative", "Company Website", "Job Portal", "LinkedIn", "Social Media", "HR Agency", "Campus", "Walk-in", "Other"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export const DECLARATION =
  "I hereby declare that the information furnished in this form is true, complete and correct to the best of my knowledge and belief. I understand that any information found false or incorrect may result in the rejection of my candidature or, if already engaged, termination of my services at any stage.";

export const WORK_SAMPLE_KEYS = ["workSample1", "workSample2", "workSample3", "workSample4", "workSample5"] as const;
/** The only fields a file may be uploaded to. */
export const FILE_FIELDS = ["photo", "resume", ...WORK_SAMPLE_KEYS] as const;

const fresherNo = { showIf: { key: "hasExperience", equals: "Yes" } };
const after12 = { showIf: { key: "done12", equals: "Yes" } };
const afterDeg = { showIf: { key: "doneDegree", equals: "Yes" } };

export const INTERVIEW_FORM: FormSpec = {
  sections: [
    {
      id: "personal",
      title: "Personal Details",
      hint: "The candidate's core information. Every starred field is required. Photo: a passport-style photograph, JPG, PNG or WebP. Resume is compulsory (PDF or Word); work samples and links are optional. Files up to 4 MB each — share anything larger as a link.",
      fields: [
        { key: "photo", label: "Candidate Photo", type: "file", wide: true },
        t("fullName", "Full Name"),
        date("dob", "Date of Birth"),
        t("age", "Age", false, { compute: (v) => ageOn(v.dob, todayYmd()) }),
        { key: "gender", label: "Gender", type: "pills", required: true, options: ["Male", "Female", "Prefer not to say"] },
        { key: "maritalStatus", label: "Marital Status", type: "pills", required: true, wide: true, options: ["Single", "Married", "Divorced", "Separated", "Widowed"] },
        yn("ownHouse", "Do you own a house?"),
        sel("houseSize", "Size of House", ["1 RK", "1 BHK", "2 BHK", "3 BHK", "4 BHK or larger"]),
        sel("bathroom", "Bathroom", ["Attached", "Common", "Both"]),
        t("nativePlace", "Native Place"),
        { key: "mobile", label: "Mobile Number", type: "phone", required: true },
        { key: "email", label: "Email Address", type: "email", required: true },
        t("address1", "Address Line 1"),
        t("address2", "Address Line 2", false),
        t("address3", "Address Line 3", false),
        t("address4", "Address Line 4", false),
        t("landmark", "Nearby Landmark", false),
        t("city", "City"),
        t("pincode", "Pincode"),
        sel("state", "State", STATES),
        yn("interviewedBefore", "Interviewed by us in the last six months?"),
        yn("differentlyAbled", "Differently abled?"),
        yn("smoke", "Do you smoke?"),
        yn("alcohol", "Do you consume alcohol?"),
        yn("policeRecord", "Do you have a police record?"),
        yn("majorIllness", "History of any major illness?"),
        { key: "resume", label: "Resume", type: "file", required: true, wide: true },
        t("link1", "Link 1", false, { placeholder: "Paste a link, e.g. https://github.com/yourname" }),
        t("link2", "Link 2", false),
        t("link3", "Link 3", false),
        ...WORK_SAMPLE_KEYS.map((key, i): FieldSpec => ({ key, label: `Work sample ${i + 1}`, type: "file" })),
      ],
    },
    {
      id: "job",
      title: "Job Details",
      hint: "The role applied for, and when the candidate can start.",
      fields: [
        t("position", "Position Applied For"),
        sel("function", "Function", FUNCTIONS),
        sel("source", "How did you learn about the opening?", SOURCES),
        yn("immediateJoining", "Immediate Joining"),
        date("earliestDate", "What is the earliest date you can join us?"),
        yn("sundayWork", "Open to Work on Sunday"),
        yn("lateWork", "Open to working till 9 PM?"),
      ],
    },
    {
      id: "education",
      title: "Education",
      hint: "Start with 10th, then add 12th and Degree / Diploma only when completed.",
      fields: [
        t("school10", "10th: Name of School"),
        t("board10", "10th: Board"),
        t("year10", "10th: Year of Passing"),
        sel("month10", "10th: Month of Passing", MONTHS),
        t("attempts10", "10th: Number of Attempts"),
        t("score10", "10th: Percentage / CGPA"),
        t("backlogs10", "10th: Backlogs / ATKTs (if any)", false),
        yn("gap10", "Academic Gap after 10th?", false),
        yn("done12", "Have you completed 12th?", true, { wide: true }),
        t("school12", "12th: Name of School / College", true, after12),
        t("board12", "12th: Board", true, after12),
        t("year12", "12th: Year of Passing", true, after12),
        { ...sel("month12", "12th: Month of Passing", MONTHS), ...after12 },
        t("score12", "12th: Percentage / CGPA", true, after12),
        yn("doneDegree", "Have you completed a Degree or Diploma?", true, { wide: true }),
        t("degreeName", "Degree / Diploma", true, afterDeg),
        t("degreeCollege", "College / University", true, afterDeg),
        t("degreeYear", "Degree: Year of Passing", true, afterDeg),
        t("degreeScore", "Degree: Percentage / CGPA", true, afterDeg),
      ],
    },
    {
      id: "latest",
      title: "Latest Work Experience",
      hint: "Capture the candidate's most recent role in full. Freshers answer No below.",
      fields: [
        yn("hasExperience", "Have you worked before?", true, { wide: true }),
        t("org", "Organisation Name", true, fresherNo),
        t("designation", "Designation", true, fresherNo),
        t("reportedName", "Reported To (Name)", true, fresherNo),
        t("reportedDesignation", "Reported To (Designation)", true, fresherNo),
        t("reportees", "Number of People Reporting to You", true, fresherNo),
        t("totalExperience", "Total Experience", true, fresherNo),
        t("fixedCtc", "Fixed Salary (Per-Annum CTC)", true, fresherNo),
        t("bonusCtc", "Bonus / Incentive (Per-Annum CTC)", true, fresherNo),
        t("monthlySalary", "Monthly Salary (auto-calculated)", false, {
          ...fresherNo,
          compute: (v) => (amount(v.fixedCtc) ? String(Math.round(amount(v.fixedCtc) / 12)) : "—"),
        }),
        t("totalSalary", "Total Salary", true, fresherNo),
        t("startTime", "Start Time", true, fresherNo),
        t("endTime", "End Time", true, fresherNo),
        yn("saturdayWorking", "Saturday Working", true, fresherNo),
        yn("sundayWorking", "Sunday Working", true, fresherNo),
        t("languages", "Languages Known"),
        t("totalJobs", "Total Number of Jobs"),
      ],
    },
    {
      id: "previous",
      title: "Previous Work Experience",
      hint: "Add each past employer before your latest one. Leave empty if there is none.",
      repeat: { key: "previous", itemLabel: "Previous", addLabel: "Add Another Previous", min: 0, max: 10 },
      fields: [
        t("org", "Organisation Name"),
        t("designation", "Designation"),
        t("reportedTo", "Reported To"),
        t("reportees", "Number of People Reporting to You"),
        date("joined", "Date of Joining"),
        date("left", "Date of Leaving"),
        t("experience", "Total Experience", false, { compute: (v) => spanBetween(v.joined, v.left) }),
        { key: "reason", label: "Reason for Leaving", type: "textarea", required: true },
        t("careerGap", "Career Gap (if any)", false),
      ],
    },
    {
      id: "family",
      title: "Family Details",
      hint: "Optional — add family details only when applicable.",
      repeat: { key: "family", itemLabel: "Member", addLabel: "Add Another Member", min: 0, max: 10 },
      fields: [
        t("name", "Name", false),
        t("relationship", "Relationship", false),
        { key: "phone", label: "Phone Number", type: "phone" },
        { key: "email", label: "Email Address", type: "email" },
      ],
    },
    {
      id: "about",
      title: "Anything you wish to tell us about yourself",
      hint: "Free-form — type it, or use the microphone to capture it by voice.",
      fields: [{ key: "about", label: "Anything you wish to tell us about yourself", type: "textarea", placeholder: "Type here, or press the microphone to capture by voice…" }],
    },
    {
      id: "declaration",
      title: "Declaration & Sign-off",
      hint: `Declaration. ${DECLARATION}`,
      fields: [
        t("recruiterName", "Recruiter's Name"),
        t("recruiterEmail", "Through whom did you come to us? (Recruiter Email)", false),
        date("declarationDate", "Date"),
        { key: "agree", label: "I confirm that the information provided above is true and correct to the best of my knowledge.", type: "pills", options: ["I Agree"], required: true, wide: true },
      ],
    },
    {
      id: "review",
      title: "Review & Submit",
      hint: "Check each section using the list, then press Submit. You can come back and edit even after submitting.",
      fields: [],
    },
  ],
};
