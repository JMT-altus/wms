import type { LetterBlock, LetterTemplate } from "./types";

/*
 * Wording follows the reference letters, with company names, addresses, contacts and
 * company-specific perks replaced by {{entity}} or blanks. An unfilled blank prints empty.
 * Declaration Letter and Work Anniversary were not in the reference: they are inferred.
 */

const p = (text: string): LetterBlock => ({ t: "p", text });
const h = (text: string): LetterBlock => ({ t: "h", text });
const title = (text: string): LetterBlock => ({ t: "title", text });
const ul = (...items: string[]): LetterBlock => ({ t: "ul", items });
const table = (rows: string[][], head?: string[]): LetterBlock => ({ t: "table", rows, head });
const sign = (who: string): LetterBlock => ({ t: "sign", who });

const BOTH = ["candidate", "employee"] as const;
const EMPLOYEE = ["employee"] as const;
const CANDIDATE = ["candidate"] as const;

const DEAR = "Dear {{name|Recipient Name}},";
const DATE = "Date: {{today|Letter date|date}}";
const DEPARTMENT = "{{department|Department|department}}";

const byKey: Record<string, LetterTemplate> = {};
function letter(key: string, t: Omit<LetterTemplate, "key">) {
  byKey[key] = { key, ...t };
}

/* ---------------------------------------------------------------- Post-Interview */

letter("selection-letter", {
  title: "Selection Letter",
  num: "1A",
  recipients: BOTH,
  blocks: [
    table([["Subject", "Selection / Offer Letter"]]),
    p(DEAR),
    p("We are delighted to welcome you to {{entity|Company}} and are pleased to offer you the position of {{position|Position}}. We look forward to having you as a part of our growing team and are confident that your skills and experience will contribute to our continued success."),
    p("Please find below the key terms of your employment:"),
    table([
      ["Joining Date", "{{joiningDate|Joining date|date}}"],
      ["Department", DEPARTMENT],
      ["Reporting Manager", "{{managerName|Reporting Manager|employee}}"],
      ["Designation", "{{designation|Designation}}"],
      ["Probation Period", "6 Months"],
      ["Salary during Probation", "{{probationSalary|Salary (during probation)}} per month (During Probation Period)"],
      ["Salary after Probation", "{{confirmedSalary|Salary (after probation)}} per month (After Probation Period)"],
    ]),
    h("Performance Incentives:"),
    p("Detailed Performance Incentive Structure will be shared with you during the course of your induction training or after {{incentiveShareAfter|e.g. 7 days}} of your joining."),
    p("For business generated through your personal connections or references, you will be entitled to {{referralShare|e.g. 20%}} of the converted business amount, subject to firm policies and successful realization of payments."),
    p("During your Probation Period, your Monthly Business Target will be {{monthlyTarget|Monthly Business Target}}."),
    p("You will become eligible for Performance Incentives only after achieving the prescribed threshold limit, if any."),
    p("Performance Incentives will be calculated on a monthly cumulative basis and paid according to the applicable incentive slabs after the threshold, if any, has been crossed."),
    h("Joining Formalities:"),
    p("To complete your onboarding process, kindly provide the following:"),
    ul(
      "A copy of your resignation acceptance letter or relieving letter from your current/previous employer.",
      "Confirmation of your proposed joining date.",
    ),
    p("Kindly complete your Onboarding Form within 2 working days of receiving this letter. Sign in to the company work management system and open the Onboarding Form at **HR and Salary → Post-Appointment → Onboarding Form**. If you are unable to sign in, please contact HR."),
    p("You will require your Aadhaar Card, PAN Card, Passport Size Photo, Cancelled Cheque of your Bank Account and your Previous Employment History to fill the Onboarding Form."),
    p("Once we receive the above documents and your joining date confirmation, we will proceed with the remaining onboarding formalities."),
    p("We are excited to have you join {{entity|Company}} and look forward to a successful and rewarding professional journey together."),
    p("If you have any questions, please feel free to contact {{hrContact1|HR contact name and phone}} or {{hrContact2|Second HR contact name and phone}}. Kindly respond to this email with a confirmation from your side."),
    p("Regards,"),
  ],
});

letter("rejection-letter", {
  title: "Rejection Letter",
  num: "1B",
  recipients: BOTH,
  blocks: [
    p(DEAR),
    p("Thank you for your time and interest in the {{position|Position Title}} role at {{entity|Company}}."),
    p("After careful consideration, we regret to inform you that we will not be moving forward with your application. We appreciate the opportunity to learn about your experience and thank you for participating in the interview process."),
    p("We wish you every success in your future endeavors."),
    p("Kind Regards,"),
  ],
});

letter("assignment-needed", {
  title: "Assignment Needed",
  num: "1C",
  recipients: BOTH,
  blocks: [
    p(DEAR),
    p("Thank you for the time you have invested with us so far. We were genuinely impressed by our conversations, and we are pleased to move you forward to the next step for the {{position|Position Title}} role at {{entity|Company}}."),
    p("As part of our process, we would like to see how you approach real work. To that end, we are sharing a short take-home assignment. It is designed to be practical rather than exhaustive — a chance for you to show us your thinking, your craft and your attention to detail."),
    h("Your assignment"),
    p("{{assignmentBrief|Assignment brief|long}}"),
    h("Submission"),
    p("Please treat this as a guided exercise, not a test with a single right answer — we care most about how you reason and how you present your work."),
    ul(
      "Kindly submit your completed assignment by {{submissionDeadline|Submission deadline}}.",
      "Share your submission via {{submissionMethod|How to submit}}.",
    ),
    p("If anything in the brief is unclear, please do reach out — asking thoughtful questions is very much welcome. We are excited to see what you come up with, and we look forward to the next conversation."),
    p("Warm regards,"),
  ],
});

letter("next-round", {
  title: "Next Round of Interview",
  num: "1D",
  recipients: BOTH,
  blocks: [
    p(DEAR),
    p("Thank you for attending the first round of the interview for the position of {{position|Job Title}}."),
    p("We are pleased to inform you that you have been shortlisted for the second round of the interview. We would like to invite you to discuss your opportunities with our firm."),
    h("Interview Details:"),
    table([
      ["Date", "{{interviewDate|Interview date|date}}"],
      ["Time", "{{interviewTime|Time}}"],
      ["Venue", "{{interviewVenue|Venue}}"],
    ]),
    p("Kindly confirm your availability by replying to this email."),
    p("We look forward to meeting you."),
    p("Warm Regards,"),
  ],
});

letter("pre-employment-training", {
  title: "Pre Employment Training Letter",
  num: "1E",
  recipients: BOTH,
  place: false,
  blocks: [
    title("Candidate Acceptance Letter – Pre-Employment Training & Evaluation"),
    table([
      ["Date", "{{today|Letter date|date}}"],
      ["Candidate Name", "{{name|Candidate Name}}"],
      ["Position Applied For", "{{position|Position Applied For}}"],
      ["Department", DEPARTMENT],
    ]),
    p("**Subject: Acceptance of Pre-Employment Training & Evaluation Program**"),
    p("Dear HR Team,"),
    p("I, {{name|Candidate Name}}, hereby acknowledge that I have been interviewed for the position of {{position|Position Applied For}} at {{entity|Company}} and have been informed about the company's 15 working-day Pre-Employment Training & Evaluation Program."),
    p("I hereby confirm my willingness to participate in the training and evaluation program and agree to the following terms:"),
    ul(
      "I understand that the training period will be for 15 working days and is intended to familiarize me with the work culture, processes, systems, products, and performance expectations of {{entity|Company}}.",
      "I understand that this is a pre-employment training and evaluation period and does not constitute confirmation of employment or guarantee the issuance of an Appointment Letter.",
      "I agree to follow all company policies, workplace rules, confidentiality requirements, attendance and punctuality standards, and instructions provided by my Reporting Manager, HR, trainers, or other authorized personnel.",
      "I understand that my performance during the training period will be evaluated on factors including technical knowledge, learning ability, adaptability, attendance, punctuality, discipline, professional conduct, communication, teamwork, and overall suitability for the role.",
      "I understand that my employment status will be reviewed and finalized on the 15th working day of the training period. If I successfully meet the company's requirements and receive management approval, I may be issued an official Appointment Letter.",
      "I understand and accept that the 15-day training period is unpaid unless I am selected for employment and issued an Appointment Letter. In such a case, {{entity|Company}} will pay me for the entire 15-day training period as per the applicable salary/payroll process.",
      // The start of this bullet was cut off in the reference; the opening words are inferred.
      "I understand that the company may end my training before the 15th working day if my performance, conduct, attendance, discipline, or suitability is found to be unsatisfactory.",
      "I understand and acknowledge that {{entity|Company}} reserves the right to amend, extend, shorten, suspend, or discontinue this policy or the Pre-Employment Training & Evaluation Program at its sole discretion, subject to applicable laws.",
      "I agree to maintain strict confidentiality regarding all company information, documents, customer data, business processes, software, intellectual property, and other confidential information that I may have access to during the training period.",
      "I confirm that I have read, understood, and voluntarily accepted the terms and conditions of the Pre-Employment Training & Evaluation Program.",
    ),
    p("I am signing this letter voluntarily and with full understanding of the above terms."),
    h("Candidate Declaration"),
    p("I, {{name|Candidate Name}}, confirm that I have understood the above terms and willingly accept the Pre-Employment Training & Evaluation Program offered by {{entity|Company}}."),
    sign("candidate"),
    table([
      ["Contact Number", "{{phone|Contact Number}}"],
      ["Email ID", "{{email|Email ID}}"],
    ]),
  ],
});

/* -------------------------------------------------------------- Post-Appointment */

letter("compliance-acknowledgment-letter", {
  title: "Employee Compliance and Acknowledgment Letter",
  num: "2",
  recipients: EMPLOYEE,
  place: false,
  blocks: [
    title("Employee Compliance & Acknowledgment Declaration"),
    p("I, {{name|Employee Name}}, hereby confirm that I have fully read, understood, completed, and reviewed all the documents, letters, and policies provided to me by {{entity|Company}} in connection with my employment, training, onboarding, and responsibilities."),
    h("Documents Acknowledged"),
    p("I confirm that I have submitted correct information in the Onboarding Form."),
    p("I confirm that I have read, understood, and agree to abide by the following documents:"),
    ul(
      "Free Training Letter / Pre-Employment Training Letter (if applicable)",
      "Assignment Needed Letter / Assignment Submission Letter (if applicable)",
      "Pre-Employment Training Acceptance Letter",
      "Offer Letter (Selection Letter)",
      "CTC Breakup Letter",
    ),
    h("Policies Acknowledged"),
    p("I further confirm that I have read, understood, and agree to comply with all the following policies of {{entity|Company}}:"),
    ul(
      "Attendance Policy",
      "Incentive Clash Policy",
      "Anti-Harassment & Non-Discrimination Policy",
      "Prevention of Sexual Harassment (POSH) Policy",
      "Employee Separation / Exit Policy",
      "Pre-Employment Training & Evaluation Policy",
      "Company Asset Document",
    ),
    h("Employee Declaration"),
    p("I hereby declare and acknowledge that:"),
    ul(
      "I have read and fully understood all the above-mentioned documents, letters, and policies and have had the opportunity to seek clarification wherever required.",
      "All information, documents, declarations, and details provided by me to {{entity|Company}} are true, complete, accurate, and genuine to the best of my knowledge.",
      "I agree to comply with all applicable company policies, procedures, rules, instructions, confidentiality requirements, and professional standards communicated to me by {{entity|Company}} from time to time.",
      "I understand that providing false, misleading, inaccurate, incomplete, or fabricated information, or concealing any material information, may constitute a serious violation of company requirements.",
      "I understand that any violation of the above-mentioned policies, documents, company rules, or other applicable requirements may result in disciplinary action, up to and including termination of employment with immediate effect, where permitted under applicable law.",
      "I understand that if my actions, misconduct, negligence, misrepresentation, policy violation, or unauthorized use or handling of company assets results in any actual financial loss, damage, or other legally recoverable loss to the Company, I may be held responsible for such loss to the extent permitted under applicable law.",
      "I acknowledge that all Company assets provided to me, including but not limited to equipment, devices, documents, access credentials, files, materials, and other property, are to be used responsibly and in accordance with the Company's policies and instructions. I agree to return all Company assets upon request or at the time of separation from the Company.",
      "I understand that the Company reserves the right to take appropriate action in case of any breach of the above documents, policies, or obligations, subject to applicable law.",
    ),
    h("Final Acknowledgment"),
    p("By signing below, I confirm that I have voluntarily read, understood, completed, and accepted the above documents and policies and agree to abide by them throughout my association with {{entity|Company}}. I understand that this acknowledgment forms part of my employment records."),
    table([
      ["Employee ID", "{{employeeId|Employee ID}}"],
      ["Designation", "{{designation|Designation}}"],
      ["Department", DEPARTMENT],
    ]),
    sign("employee"),
  ],
});

letter("policy-signature-letter", {
  title: "Policy Signature Letter",
  num: "3",
  recipients: EMPLOYEE,
  place: false,
  blocks: [
    title("Policy Acknowledgement Letter"),
    table([
      ["Date", "{{today|Letter date|date}}"],
      ["Employee Name", "{{name|Employee Name}}"],
      ["Employee ID", "{{employeeId|Employee ID}}"],
      ["Designation", "{{designation|Designation}}"],
      ["Department", DEPARTMENT],
    ]),
    p("**Subject: Acknowledgement and Acceptance of Company Policies**"),
    p("I hereby confirm that I have read, understood, and reviewed the policies and guidelines of {{entity|Company}} applicable to my employment and responsibilities. The policies are as below:"),
    ul(
      "Prevention of Sexual Harassment",
      "Anti-Harassment and Non-Discrimination Policy",
      "Pre-Employment Training & Evaluation Policy",
      "Prevention & Management of Employee Separation (Exit Policy)",
      "Incentive Clash Policy",
      "Attendance Policy",
      "Company Asset Management Policy",
      "Employee Travel and Railway Pass Policy",
    ),
    p("I understand that these policies have been established to maintain a professional, disciplined, respectful, and productive work environment. I agree to abide by and comply with all applicable company policies, rules, procedures, and instructions during my association with {{entity|Company}}."),
    p("I understand that it is my responsibility to remain aware of and comply with the policies applicable to me. In case of any non-compliance, violation, or breach of company policy, I understand that Management reserves the right to review the matter and take appropriate action or make an appropriate decision in accordance with the applicable policy and company rules, subject to applicable law."),
    p("I acknowledge that any action taken by Management in relation to a policy violation may include disciplinary measures, where applicable."),
    p("By signing below, I confirm that I have read and understood the company policies and agree to abide by them throughout my employment with {{entity|Company}}."),
    h("Employee Acknowledgement"),
    sign("employee"),
  ],
});

const guardianRows = (n: 1 | 2) => [
  ["Full Name", `{{parent${n}Name|Full name}}`],
  ["Relationship with Intern", `{{parent${n}Relation|Relationship}}`],
  ["Contact Number", `{{parent${n}Phone|Contact number}}`],
  ["Email Address", `{{parent${n}Email|Email address}}`],
  ["Address", `{{parent${n}Address|Address}}`],
];

letter("undertaking-minor-letter", {
  title: "Undertaking Minor Letter",
  num: "4",
  recipients: CANDIDATE,
  signature: "none",
  blocks: [
    p("To,"),
    p("{{principalName|Principal / owner name}},"),
    p("{{entity|Company}},"),
    p("{{officeAddress|Office address|long}}"),
    p("Email: {{principalEmail|Principal email}}"),
    p(DATE),
    p("**Subject: Undertaking for Internship Participation by our minor son / daughter**"),
    p("Dear {{principalName|Principal / owner name}},"),
    p("I, the undersigned, hereby submit this Undertaking in connection with the internship of my ward / child at {{entity|Company}}. I acknowledge and agree to the following terms and conditions, which govern the participation of a minor (below the age of 18 years) in an internship programme at the organisation."),
    h("1. DETAILS OF THE INTERN"),
    table([
      ["Full Name of Intern", "{{name|Full name of intern}}"],
      ["Date of Birth", "{{dateOfBirth|Date of birth|date}} Age as on Date: {{age|Age}}"],
      ["Current Class / School", "{{school|Current class / school}}"],
      ["Internship Duration", "From {{internFrom|Internship from|date}} To {{internTo|Internship to|date}}"],
      ["Emergency Contact", "{{emergencyContact|Emergency contact}}"],
      ["Mode of Internship", "In-Person"],
    ]),
    h("2. DETAILS OF PARENT 1 / GUARDIAN 1"),
    table(guardianRows(1)),
    h("3. DETAILS OF PARENT 2 / GUARDIAN 2"),
    table(guardianRows(2)),
    h("4. UNDERTAKING AND DECLARATIONS"),
    p("I, as the parent/legal guardian of the above-named minor intern, hereby solemnly undertake and declare as follows:"),
    p("4.1 Consent for Participation: I grant full and informed consent for my ward to participate in the internship programme offered by {{entity|Company}} for the duration specified above."),
    p("4.2 Acknowledgement of Age: I confirm that my ward is {{age|Age}} years of age and does not meet the statutory employment age requirement. I understand that this internship is strictly for learning and developmental purposes and does not constitute employment or any contractual obligation of a labour nature."),
    p("4.3 Compliance with Laws: I acknowledge that this arrangement shall be governed by the applicable provisions of the Child Labour (Prohibition and Regulation) Act, 1986 and all other applicable laws concerning minors. The internship shall not involve any hazardous, manual, or prohibited work."),
    p("4.4 Working Hours: I confirm that my ward's internship hours will be {{internHours|e.g. 10:30 am to 7:30 pm}} (Monday to Friday) and shall not interfere with school hours, academic commitments, or rest time. Weekend or holiday work shall require my prior express consent."),
    p("4.5 Supervision: I acknowledge that my ward shall be supervised at all times by a designated mentor at {{entity|Company}} and that I shall be reachable during all internship hours for any emergency or communication."),
    p("4.6 Conduct and Discipline: I undertake that my ward shall adhere to the code of conduct, confidentiality requirements, and professional standards of {{entity|Company}} for the duration of the internship. Any breach of conduct may result in immediate termination of the internship."),
    p("4.7 Confidentiality: I and my ward agree to maintain strict confidentiality with respect to any proprietary, sensitive, or internal information of {{entity|Company}} that may come to our knowledge during the internship, both during and after the internship period."),
    p("4.8 Health & Safety: I confirm that my ward is medically fit to participate in the internship and shall inform {{entity|Company}} of any health conditions or special requirements. {{entity|Company}} shall not be held responsible for any pre-existing conditions."),
    p("4.9 Insurance & Liability: I acknowledge that {{entity|Company}} shall not be liable for any injury, illness, accident, or loss suffered by my ward during the internship period, unless arising from gross negligence on the part of the organisation. I agree to arrange appropriate personal insurance coverage for my ward."),
    p("4.10 Withdrawal & Termination: I understand that either party may withdraw from this internship arrangement with prior written notice of at least 3 (three) business days. {{entity|Company}} reserves the right to terminate the internship immediately in the event of misconduct or breach of any undertaking herein."),
    p("4.11 Remuneration: I understand and agree that this internship carries a stipend of {{stipend|Stipend amount in Rs.}} (as applicable), and does not entitle my ward to any full-time employment with {{entity|Company}} now or in the future."),
    h("5. DECLARATION"),
    p("I declare that the information provided above is true, complete, and accurate to the best of my knowledge. I have read and understood this Undertaking in its entirety and agree to be bound by the terms herein. I understand that this document shall be retained on record by {{entity|Company}}."),
    p("In witness whereof, I have signed this Undertaking on the date first mentioned above."),
    sign("parent / guardian"),
    sign("intern"),
    p("______________________ Signature of HR Representative, {{entity|Company}}"),
    p("______________________ Date & Official Stamp"),
  ],
});

letter("appointment-letter", {
  title: "Appointment Letter",
  num: "5",
  recipients: BOTH,
  blocks: [
    p("To,"),
    p("{{name|Recipient Name}}"),
    p("{{address|Address|long}}"),
    table([["Subject", "Letter of Appointment"]]),
    p(DEAR),
    p("We are pleased to inform you that you are hereby appointed as {{designation|Designation}} at {{entity|Company}} – {{place|Office city}} office, as per the terms and conditions discussed and agreed upon as under:"),
    h("Terms and Conditions"),
    h("1. Appointment"),
    p("This appointment is effective from {{effectiveDate|Effective date|date}}."),
    h("2. Posting"),
    ul(
      "That your duty hours, place of work and your transfer from one department to another or from one Firm to another associated Firm, one area to another area or one state to another state will be within the management's discretion and you will abide with all such decisions without any hesitation or without any extra demand of remuneration.",
      "Your place of work, in the first instance, will be {{place|Office city}}. However, you will be required to travel for duty anywhere in India, depending on the needs of the organization. You will be asked beforehand and your consent will be taken before committing to the client.",
    ),
    h("3. Joining Formalities"),
    p("All new employees including trainees are expected to carry the following documents on the day of joining:"),
    ul(
      "Originals and photocopies of your qualifications",
      "Date of birth proof",
      "Address proof",
      "2 passport size photographs",
      "Experience Certificates or Clearance Letter (If a situation requires, certain provisions can be by-passed. The concerned officer or manager will write a remark mentioning why the process was by-passed)",
      "Proof of last drawn salary for 3 consecutive months: (1) bank statement for the last 3 months and (2) latest salary slip from the previous employer or a direct mail from the previous employer to the designated person at {{entity|Company}}, as will be informed at the time of joining.",
      "Relieving Letter",
    ),
    h("4. Probation"),
    ul(
      "You will be on probation for a period of {{probationPeriod|e.g. 6 (six months)}}, from your date of joining, after which your performance will be appraised. You will be confirmed in your appointment in writing on successful completion of the said probationary period. In case no confirmation is made in writing at the end of the probationary period, it will be deemed to have extended until the Firm confirms in writing otherwise.",
      "During the probation period, we may terminate your position immediately (usually in 3 working days) and you may terminate this Agreement by giving {{probationNotice|e.g. 15 days}} notice in writing.",
    ),
    h("5. Broad Job Description"),
    p("{{jobDescription|Broad job description|long}}"),
    h("6. Compensation & Benefits"),
    ul(
      "Your detailed Salary Break-up is available in the Cost to Firm Break-up annexed.",
      "You will receive a fixed compensation of {{probationSalary|Compensation (probation)}} during your probationary period and {{confirmedSalary|Compensation (confirmed)}} after completion of the probationary period. This will be the total cost per month to the Firm. The payment of your compensation shall be subject to such statutory and/or income tax deductions at source as may be required in accordance with the applicable legislation in force from time to time.",
      "{{entity|Company}} will have a right to restructure your total compensation package into various components without adversely affecting the total compensation payable to you under this letter of appointment.",
      "Salary will be paid to you on or before the 10th of every month by cheque or through internet banking only.",
      "We do not have a bonus policy.",
      "Your future increments or promotion or any other salary increase shall be based on performance incentives earned, merit, considering your periodic and consistent overall performance, your willingness and ability to take more challenges, your own appetite for growth, business conditions and other parameters fixed from time to time at the discretion of the management and shall not be considered merely as a matter of your right.",
      "If you decide on your own to leave the Firm without serving the notice period, then the Firm is not liable to pay your current month's salary.",
      "No show at work without intimation will also result in non-payment of dues.",
      "Salary per day shall be calculated on the basis of the number of days in that month, i.e. 28, 29, 30 or 31 days.",
    ),
    h("7. Expense Reimbursement Policy"),
    p("You will not be reimbursed for any out of pocket expenses that you incur for traveling from your residence to office. Conveyance & Travel Expenses will be paid for your travel to client places from time to time if you get involved in field work."),
    h("8. Notice Period"),
    p("Either party, by stating their intention to do so in writing, may terminate this employment at any time, provided that at least 1 month notice is given in case of a Non-Managerial Position and 2 months notice in case of a Managerial Position. If for any reason you decide to be a no show at work during your probation or after confirmation of your employment, the Firm shall not be liable to compensate you for the number of days from the last day of the previous calendar month. Further, if you decide to quit without completing the notice period, the Firm shall not be liable to compensate you for the number of days from the last day of the previous calendar month."),
    h("9. Working Hours"),
    p("You are expected to adhere to the office timing which is {{officeHours|e.g. 10:30 AM to 7:30 PM}}. If you wish to take a break or go out of the office for personal work, you will do so with the prior approval of your respective manager. Lunch time shall be limited to 30 minutes. Excessive breaks will be regarded as half day and disciplinary action may be taken."),
    p("You may be required to work beyond standard office hours on a few days to complete any balance work given to you or to meet any deadline set by the management. Such times will not be eligible for any kind of compensation against hours where you may have worked less."),
    p("During the days when we have company events or a sales event, you will be required to come early or stay late."),
    p("You will be marked as Checked In Late if you enter the office or the client's place beyond 15 minutes of your reporting time. You will also be marked as Checked Out Early if you leave earlier than closing time from the office or from the client's place. 3 or more late marks in a calendar month would be treated as absent for the day. Reporting at the office or at the client's place post 11 AM shall be treated as half day as well. Accordingly, your salary compensation shall be reduced. Please read the updated Attendance Policy of the Firm on the first day of your joining."),
    p("The Firm exclusively reserves the right to give you any exception to the above mentioned rules regarding working hours. Given the stage and nature of our work, all employees have different timings. If any exception is given to you, it will not be considered as your right in any way. The Firm may choose to have different rules regarding working hours for different employees. You will not be allowed to challenge the decision of the management under any circumstances."),
    h("10. Leave Policy"),
    p("After your probation is complete, the Firm offers 7 paid leaves that you can utilize anytime during the year, out of which 3 leaves can be utilised in the first 6 months and the remaining 4 leaves can be utilised in the next 6 months."),
    p("If we are working on a Sunday or a Public Holiday, you can avail a compensatory off in the following week. In such a case, you will be given a full day compensatory leave in the following week. If you do not take compensatory leave, you will be paid an extra day of salary. Employees in the probation period do not have the privilege of the 7 leaves. Any additional leaves beyond 7 days in a year shall be considered as Leave Without Pay and they shall be adjusted from your salary."),
    p("For availing any leave longer than 2 days, prior notice of 7 days shall be sent to your manager in writing for approval. The Firm exclusively reserves the right to give you any exception to the above mentioned rules regarding leave policy. Given the stage, nature of our work and religious faith of different employees, all employees will be given leaves on different days. If any exception is given to you, it will not be considered as your right in any way. The Firm may choose to have different rules regarding granting leaves to different employees. You will not be allowed to challenge the decision of the management under any circumstances."),
    h("11. Dress Code"),
    table([
      ["Men", "Formal Trousers, Shirt & Formal Shoes & hair neatly groomed"],
      ["Women", "Formal Wear / Traditional attire covering knee and covered shoulders at all times & hair neatly groomed"],
    ]),
    p("During monsoons, you can keep a pair of formal shoes and a change of clothes in the office. Management reserves the right to direct you to dress or present yourself in an appropriate standard as a condition of your employment."),
    h("12. Termination"),
    p("Your services will stand terminated on the following grounds:"),
    ul(
      "In the event of your being guilty of misconduct or inattention or negligence in the discharge of your duties in the conduct of the Firm's business, or such misdemeanor which is likely to affect, or affects, the reputation of the Firm's working, or of any breach of terms and conditions herein, the Firm reserves its rights to terminate your services at any given point of time, with immediate effect, without any compensation or notice.",
      "If you are found to not possess the desired competence, skills, willingness, qualification or experience, which do not conform to the rules and/or requirements of the Firm, as may be required from time to time and necessary for the continuation of businesses or its exigencies, or on account of redundancy.",
    ),
    h("13. Confidentiality"),
    p("You will undertake that, while in the employment of the Firm, and for a period of 36 months after separation from the Firm, for any reason whatsoever, you will:"),
    p("Keep confidential and not disclose to any unauthorized persons:"),
    p("i) All Firm information, business, and financial interests."),
    p("ii) Firm intelligence, consisting of sensitive research, either acquired or in the process of being carried out."),
    p("iii) Technical capability learned, acquired or developed during the course of employment."),
    p("iv) Commercial intelligence disclosed to you and/or acquired by you during your employment."),
    p("v) Any Client/Participant related personal or work/business related details that you shall be provided, learned, gathered or come across during the course of your employment under any circumstances. You will, at all times, maintain 100% Client/Participant confidentiality about sensitive as well as non-sensitive information."),
    ul(
      "Not employ, use and/or engage the confidential information for any purposes other than the business of the Firm and only during the course of your employment with the Firm.",
      "Not solicit or endeavor to entice any employee or person involved, directly or indirectly, from any of the Firm's operations.",
      "You shall faithfully and to the best of your ability perform the duties that may be entrusted to you from time to time by the management. You will be bound by rules, regulations, and orders promulgated by the management in relation to conduct, discipline and policy matters.",
      "You will not seek membership of any local or public bodies without first obtaining the specific permission of the management. In the event of your becoming a member without following the due process as mentioned, it shall amount to contravention of the provision of employment conditions and the management reserves the right to take appropriate actions including dispensing with your services, as it may deem fit.",
      "Other than the above, you will have to sign a Comprehensive Confidentiality Agreement, Training Confidentiality Agreement, Prevention of Sexual Harassment Policies, Attendance & Leave Policy, Anti-Harassment & Non-Discrimination Policy, Exit Policy, Conflict Policy and any other policy introduced and/or updated by the Management from time to time on your date of joining as a necessary condition of your employment.",
    ),
    h("14. Safety Precautions"),
    p("While in employment with the Firm, you are required to handle with care all office property and equipment within and outside the premises. You shall follow safety standards and shall not commit any breach of them. Any books, files, documents, PDFs, videos, images (soft copies & hard copies), email account, Google Drives, cloud folders and files, hard disks, DVDs, CDs, circulars and items of equipment of the Firm which might be supplied to you in connection with your work shall at all times remain the property of the Firm and shall be returned by you to the Firm upon your ceasing to be in the Firm's employment. If you fail to do so, the Firm is entitled to withhold payment of your dues, if any, and/or take such other steps as may be called for to recover them from you, including but not restricted to filing a police complaint or registering a case with judicial authorities."),
    h("15. Ownership of Content"),
    p("Any kind of content created by you in the course of your employment shall be the property and in the sole ownership of the Firm only. You are prohibited from reproducing, copying, claiming or plagiarising the content anywhere without prior permission in writing from the Firm."),
    h("16. Jurisdiction"),
    p("All disputes arising out of this letter will be subject to the jurisdiction of the {{place|Office city}} courts. The Courts, Tribunals and/or authorities at {{place|Office city}} only shall have jurisdiction to entertain, try and decide such disputes or differences arising out of or pertaining to this contract of employment, irrespective of your working office being elsewhere at those times."),
    h("17. Language for Communication"),
    p("English is the language which will be used for communication with the employee at any time during the employment tenure."),
    h("18. Personal Information"),
    p("You will have to inform the Firm in writing of any change in your personal details like mobile number, alternate number, residence address, email address or marital status within two working days of such change."),
    h("19. Amendments"),
    p("Amendments to the above terms and conditions, if any, will be made in writing. Please sign and return the duplicate copy of this letter of appointment (initialing each page) as a token of your having accepted the above terms and conditions, or e-sign using the Aadhaar based OTP system, which shall be considered as digitally signed."),
    p("Welcome aboard and wish you the very best."),
  ],
});

// Inferred: not captured in the reference.
letter("declaration-letter", {
  title: "Declaration Letter",
  num: "6",
  recipients: EMPLOYEE,
  signature: "none",
  blocks: [
    title("Employee Declaration"),
    table([
      ["Date", "{{today|Letter date|date}}"],
      ["Employee Name", "{{name|Employee Name}}"],
      ["Employee ID", "{{employeeId|Employee ID}}"],
      ["Designation", "{{designation|Designation}}"],
      ["Department", DEPARTMENT],
    ]),
    p("I, {{name|Employee Name}}, employed with {{entity|Company}}, hereby declare that:"),
    ul(
      "I have read and understood the letters, documents and policies issued to me in connection with my employment.",
      "I have had the opportunity to seek clarification wherever required.",
      "The information and documents I have provided to {{entity|Company}} are true, complete and accurate to the best of my knowledge.",
      "I will inform HR in writing of any change in the information provided by me.",
      "I agree to abide by the applicable policies of {{entity|Company}}, as amended from time to time.",
    ),
    sign("employee"),
  ],
});

letter("end-of-probation-period", {
  title: "End of Probation Period",
  num: "7",
  recipients: EMPLOYEE,
  place: false,
  blocks: [
    p(DATE),
    p("To,"),
    p("{{name|Employee Name}}"),
    p("**Subject: Confirmation of Employment Upon Successful Completion of Probation**"),
    p(DEAR),
    p("We are pleased to inform you that you have successfully completed your probation period, which commenced on {{probationStart|Probation start date|date}} and concluded on {{probationEnd|Probation end date|date}}."),
    p("Based on your performance, commitment, and contribution to {{entity|Company}}, we are delighted to confirm your appointment as a permanent employee in the position of {{designation|Designation}}, effective {{effectiveDate|Effective date|date}}."),
    p("During your probation, you demonstrated professionalism, dedication, and a positive attitude towards your responsibilities. We appreciate your efforts and look forward to your continued contribution to the growth and success of the Firm."),
    p("Your employment will continue under the terms and conditions outlined in your Appointment Letter and in accordance with the Firm's policies, as amended from time to time. All applicable employee benefits and entitlements will be available to you in accordance with Firm policy."),
    p("Congratulations on successfully completing your probation. We wish you continued success and look forward to a long and rewarding association with {{entity|Company}}."),
    p("Yours sincerely,"),
  ],
});

const earning = (label: string, key: string) => [
  `${label} ( {{${key}Pct|%}} % of CTC)`,
  `{{${key}Monthly|Per month}}`,
  `{{${key}Annual|Per annum}}`,
];

letter("ctc-breakup-letter", {
  title: "CTC Breakup Letter",
  num: "8",
  recipients: EMPLOYEE,
  ctcCalculator: true,
  blocks: [
    title("Cost to the Firm Structure with Break-up"),
    table([
      ["Name", "{{name|Name}}"],
      ["Designation", "{{designation|Designation}}"],
    ]),
    table(
      [
        ["**A. Earnings**", "", ""],
        earning("Basic Salary", "basic"),
        earning("House Rent Allowance", "hra"),
        earning("Medical Allowance", "medical"),
        earning("Conveyance", "conveyance"),
        earning("Uniform Allowance", "uniform"),
        ["**Gross Salary**", "{{ctcMonthly|Per month}}", "{{ctcAnnual|Per annum}}"],
        ["**B. Deductions**", "", ""],
        ["Professional Tax (PT)", "{{ptMonthly|Per month}}", "{{ptAnnual|Per annum}}"],
        ["**Total Deductions**", "{{ptMonthly|Per month}}", "{{ptAnnual|Per annum}}"],
        ["**Net Monthly Take-Home**", "{{netMonthly|Per month}}", "{{netAnnual|Per annum}}"],
      ],
      ["Components", "Per Month", "Per Annum"],
    ),
    p("In February the PT will be Rs. 300/- as per government PT rules; in the rest of the months it will be Rs. 200/-."),
    h("Notes"),
    p("1. Six months probation, six days working."),
    p("2. Reimbursement of conveyance for client visits will be paid as per firm policy."),
    h("Growth Journey"),
    p("{{learningProgrammes|Learning programmes offered to this employee|long}}"),
    ul(
      "Exposure to a live case study on business owners' sales, operations & production challenges and the strategy to overcome them.",
      "An opportunity to handle and hand-hold entrepreneurs from the 7th month.",
    ),
    p("{{customPerks|Custom perks / notes|long}}"),
  ],
});

/* ------------------------------------------------------------- During Employment */

letter("employee-of-the-month", {
  title: "Employee of the Month",
  num: "9",
  recipients: EMPLOYEE,
  blocks: [
    title("Employee of the Month Award Letter"),
    p("To: {{name|Employee Name}}"),
    p("Position: {{designation|Job Title}}"),
    p("**Subject: Congratulations on Being Named Employee of the Month**"),
    p(DEAR),
    p("Congratulations on being selected as our Employee of the Month for {{monthYear|Month, Year}}!"),
    p("This recognition is awarded in appreciation of your exceptional dedication, outstanding performance, and positive attitude. Your commitment to excellence, willingness to support your colleagues, and consistent efforts to go above and beyond have made a significant impact on our team and organization."),
    p("Your professionalism, reliability, and strong work ethic set an excellent example for others. We sincerely appreciate the enthusiasm and passion you bring to your role each day."),
    p("On behalf of the entire management team, thank you for your valuable contributions. We are proud to have you as part of our organization and look forward to your continued success."),
    p("Please accept our heartfelt congratulations on this well-deserved recognition. Keep up the outstanding work!"),
    p("With appreciation,"),
  ],
});

letter("birthday", {
  title: "Birthday",
  num: "10",
  recipients: EMPLOYEE,
  signature: "none",
  blocks: [
    p(DEAR),
    title("Happy Birthday!"),
    p("On your special day, we simply want to say thank you for being you. Your dedication, positivity, and the way you support those around you make our workplace a better place every day."),
    p("We hope this year brings you good health, endless happiness, exciting opportunities, and beautiful moments with the people you love. May you continue to grow, dream big, and achieve everything your heart desires."),
    p("Enjoy your day — you truly deserve to be celebrated."),
    p("Wishing you a birthday filled with joy, love, and unforgettable memories!"),
    p("With warmest wishes,"),
    p("Your {{entity|Company}} Family"),
  ],
});

// Inferred: not captured in the reference.
letter("work-anniversary", {
  title: "Work Anniversary",
  num: "11",
  recipients: EMPLOYEE,
  signature: "none",
  blocks: [
    p(DEAR),
    title("Happy Work Anniversary!"),
    p("Today marks {{years|Number of years}} of your journey with {{entity|Company}}, and we want to say thank you."),
    p("Your dedication, hard work and the support you give your colleagues have made a real difference to our team. We are proud to have you with us."),
    p("We look forward to many more milestones together and wish you continued growth and success."),
    p("With warmest wishes,"),
    p("Your {{entity|Company}} Family"),
  ],
});

letter("resignation-rejection-letter", {
  title: "Resignation Rejection Letter",
  num: "12",
  recipients: EMPLOYEE,
  blocks: [
    p("To,"),
    p("{{name|Employee Name}}"),
    p("**Subject: Rejection of Your Resignation**"),
    p(DEAR),
    p("This is with reference to your resignation letter dated {{resignationDate|Resignation date|date}}, wherein you expressed your intention to resign from your position at {{entity|Company}}."),
    p("After careful consideration, the management has decided not to accept your resignation at this time due to ongoing business requirements and the critical nature of your role within the organization."),
    p("We sincerely value your contributions and believe your continued association with the firm is important. We request that you continue in your current position and work with the management to address any concerns or issues that may have influenced your decision."),
    p("If you would like to discuss your reasons for resigning, we would be pleased to meet with you and explore possible solutions."),
    p("Accordingly, your resignation is not accepted as of the date of this letter. We look forward to your continued support and commitment to the organization."),
    p("Thank you for your understanding and cooperation."),
    p("Regards,"),
  ],
});

letter("resignation-acceptance-letter", {
  title: "Resignation Acceptance Letter",
  num: "13",
  recipients: EMPLOYEE,
  place: false,
  blocks: [
    title("Resignation Acceptance Letter"),
    table([
      ["Date", "{{today|Letter date|date}}"],
      ["Employee Name", "{{name|Employee Name}}"],
      ["Employee ID", "{{employeeId|Employee ID}}"],
      ["Designation", "{{designation|Designation}}"],
      ["Department", DEPARTMENT],
    ]),
    p("**Subject: Acceptance of Resignation**"),
    p(DEAR),
    p("This is with reference to your resignation submitted on {{resignationDate|Resignation date|date}} from the position of {{designation|Designation}} at {{entity|Company}}."),
    p("We hereby confirm that your resignation has been formally accepted by the Management."),
    p("Your last working day with the Company will be {{lastWorkingDay|Last working day|date}}, subject to completion of the applicable notice period, handover responsibilities, and other exit formalities as per Company policy."),
    p("You are required to complete the following before your last working day:"),
    ul(
      "Complete the necessary handover of your responsibilities, work, documents, and pending assignments to the concerned person/team.",
      "Return all Company assets, documents, equipment, access cards, and other Company property in your possession.",
      "Complete all applicable exit and clearance formalities.",
      "Ensure that any outstanding Company-related matters are appropriately resolved before your last working day.",
      "Continue to comply with the Company's applicable policies, confidentiality obligations, and other terms applicable to you until your separation is formally completed.",
    ),
    p("Your final settlement and other applicable separation documents will be processed upon completion of the required exit formalities and clearances, in accordance with Company policy."),
    p("We thank you for your contributions during your association with {{entity|Company}} and wish you success in your future endeavours."),
  ],
});

/* ------------------------------------------------------------- Appraisal Letters */

letter("promotion-letter", {
  title: "Promotion Letter",
  num: "14",
  recipients: EMPLOYEE,
  blocks: [
    p(DATE),
    p("To,"),
    p("{{name|Employee Name}}"),
    p("**Subject: Promotion & Elevation of Role**"),
    p(DEAR),
    p("Congratulations! In recognition of your consistent performance and commitment to {{entity|Company}}, the management is delighted to promote you from {{designation|Current Designation}} to {{newDesignation|New Designation}}, with effect from {{effectiveDate|Effective date|date}}. The details of your elevated role are set out below."),
    table([
      ["From", "{{designation|Current Designation}}"],
      ["To", "{{newDesignation|New Designation}}"],
      ["Effective Date", "{{effectiveDate|Effective date|date}}"],
      ["Reporting To", "{{managerName|Reporting To|employee}}"],
    ]),
    p("In your new role you will be entrusted with greater responsibilities and are expected to lead by example, uphold the highest standards of professionalism and mentor those around you. The management has full confidence in your ability to excel in this position and to continue growing with the organisation."),
    p("Your revised compensation, if any, arising out of this promotion will be communicated to you separately through the detailed CTC break-up."),
    p("Once again, congratulations on this well-deserved promotion. We wish you continued success and a rewarding journey ahead with {{entity|Company}}."),
    p("Regards,"),
  ],
});

letter("salary-revision-letter", {
  title: "Salary Revision Letter",
  num: "15",
  recipients: EMPLOYEE,
  blocks: [
    p(DATE),
    p("To,"),
    p("{{name|Employee Name}}"),
    p("**Subject: Revision in Compensation — Salary Increment**"),
    p(DEAR),
    p("In recognition of your performance, dedication and valuable contribution to {{entity|Company}}, the management is pleased to revise your compensation with effect from {{effectiveDate|Effective date|date}}. The revised details of your compensation are set out below."),
    table([
      ["Present CTC (Rs./annum)", "{{oldCtc|Present CTC}}"],
      ["Revised CTC (Rs./annum)", "{{newCtc|Revised CTC}}"],
      ["Effective Date", "{{effectiveDate|Effective date|date}}"],
      ["Designation", "{{designation|Designation}}"],
    ]),
    p("All other terms and conditions of your Appointment Letter remain unchanged and in full force. The detailed break-up of your revised CTC is annexed to this letter for your reference."),
    p("Congratulations on this well-deserved increment. We deeply appreciate your efforts and look forward to your continued success and long association with {{entity|Company}}."),
    p("Regards,"),
  ],
});

letter("appraisal-promotion-letter", {
  title: "Appraisal + Promotion Letter",
  num: "16",
  recipients: EMPLOYEE,
  ctcCalculator: true,
  place: false,
  blocks: [
    title("Promotion & Salary Revision Letter"),
    table([
      ["Date", "{{today|Letter date|date}}"],
      ["Employee Name", "{{name|Employee Name}}"],
      ["Current Designation", "{{designation|Current Designation}}"],
      ["Department", DEPARTMENT],
    ]),
    p("**Subject: Promotion and Salary Revision**"),
    p(DEAR),
    p("We are pleased to inform you that, in recognition of your performance, contribution, dedication, and progress within the organization, the management has decided to promote you from {{designation|Current Designation}} to {{newDesignation|New Designation}}, effective {{effectiveDate|Effective date|date}}."),
    p("Along with your promotion, your compensation has also been revised. Your revised salary will be {{ctcMonthly|New monthly salary}} per month / {{ctcAnnual|New annual CTC}} per annum, effective from {{effectiveDate|Effective date|date}}."),
    h("Revised Employment Details"),
    table(
      [
        ["Designation", "{{designation|Current Designation}}", "{{newDesignation|New Designation}}"],
        ["Department", DEPARTMENT, "{{newDepartment|Revised Department|department}}"],
        ["Monthly Salary", "{{oldSalary|Old monthly salary}}", "{{ctcMonthly|New monthly salary}}"],
        ["Annual CTC", "{{oldCtc|Old annual CTC}}", "{{ctcAnnual|New annual CTC}}"],
        ["Effective Date", "—", "{{effectiveDate|Effective date|date}}"],
        ["Reporting Manager", "{{managerName|Current Reporting Manager|employee}}", "{{newManagerName|New Reporting Manager|employee}}"],
      ],
      ["Particular", "Existing", "Revised"],
    ),
    h("Promotion – Terms & Conditions"),
    ul(
      "Effective Date: The promotion and revised compensation will be effective from {{effectiveDate|Effective date|date}}. Salary revisions will be applicable from this date unless otherwise specified in writing by the management.",
      "Role & Responsibilities: With the promotion, you will assume the responsibilities, duties, and authority associated with the new position. You may also be assigned additional responsibilities based on business requirements.",
      "Performance Expectations: The promotion reflects your performance to date and is accompanied by an expectation of continued performance, achievement of assigned targets/KPIs, and professional conduct in your new role.",
      "Performance Review: Your performance in the promoted role will continue to be reviewed periodically in accordance with the company's appraisal and performance-management process.",
      "Company Policies: You will remain bound by all applicable policies, procedures, rules, confidentiality requirements, code of conduct, attendance requirements, and other employment terms of {{entity|Company}}.",
      "Reporting & Accountability: You will report to {{newManagerName|New Reporting Manager|employee}} or any other person designated by management and will be accountable for the responsibilities assigned to your position.",
      "Salary & Benefits: The revised salary mentioned in this letter will supersede the previous salary structure from the effective date. Other benefits, allowances, deductions, and statutory contributions will continue to be governed by applicable company policy and law.",
      "No Automatic Future Increment: This promotion and salary revision do not create an entitlement to a further increment or promotion at any particular date. Future revisions will be based on performance, business requirements, company policy, and management decisions.",
      "Probation/Review Period, if Applicable: Where applicable, the employee may be subject to a review period of {{reviewMonths|Review period in months}} months in the new position. Continued placement in the promoted role will be subject to satisfactory performance during this period.",
      "Business Requirements: The company reserves the right to reasonably modify responsibilities, reporting structures, targets, or work assignments in accordance with business requirements and organizational needs.",
      "Confidentiality: The employee is expected to maintain confidentiality regarding company information, client information, business data, salary/compensation information where required by company policy, and other confidential matters.",
      "Acceptance: By signing this letter, you acknowledge and accept the promotion, revised compensation, responsibilities, and terms and conditions applicable to your new role.",
    ),
    h("Congratulations"),
    p("We appreciate your contribution to {{entity|Company}} and recognize your efforts and progress within the organization. We look forward to your continued commitment, growth, and success in your new role."),
    p("Congratulations on your promotion!"),
    h("Employee Acknowledgement"),
    p("I, {{name|Employee Name}}, acknowledge that I have received, read, understood, and accepted this Promotion & Salary Revision Letter, including the terms and conditions applicable to my promoted position."),
    sign("employee"),
    table([["New Designation", "{{newDesignation|New Designation}}"]]),
  ],
});

/* -------------------------------------------------------------------------- Exit */

const amount = (label: string, key: string) => [label, `Rs. {{${key}|Amount}}`];

letter("ffs", {
  title: "FFS",
  num: "17",
  recipients: EMPLOYEE,
  place: false,
  blocks: [
    title("Full and Final Settlement Letter"),
    p(DATE),
    p("To:"),
    p("Employee Name: {{name|Employee Name}}"),
    p("**Subject: Full and Final Settlement**"),
    p(DEAR),
    p("This letter confirms that you have been relieved from the services of {{entity|Company}} effective {{lastWorkingDay|Last working day|date}}, following the completion of all exit formalities."),
    p("We inform you that your Full and Final Settlement has been processed. The details are as follows:"),
    table([
      amount("Salary up to Last Working Date", "salaryDue"),
      amount("Leave Encashment", "leaveEncashment"),
      amount("Incentives/Bonus (if applicable)", "incentives"),
      amount("Reimbursements", "reimbursements"),
      amount("Other Earnings", "otherEarnings"),
      amount("**Gross Payable**", "grossPayable"),
      amount("Notice Pay Recovery (if applicable)", "noticeRecovery"),
      amount("Loan/Advance Recovery", "loanRecovery"),
      amount("Tax/Statutory Deductions", "taxDeductions"),
      amount("Other Deductions", "otherDeductions"),
      amount("**Total Deductions**", "totalDeductions"),
      amount("**Net Amount Payable**", "netAmount"),
    ]),
    p("The net settlement amount of Rs. {{netAmount|Net amount}} has been paid to you through {{paymentMethod|Payment method}} on {{paymentDate|Payment date|date}}."),
    p("By accepting this settlement, it is understood that all salary, benefits, reimbursements, and other dues arising out of your employment with {{entity|Company}} have been fully settled, and no further financial claims remain outstanding from either party, except as may be required by applicable law."),
    p("We thank you for your contributions during your tenure with {{entity|Company}} and wish you every success in your future endeavors."),
    p("Sincerely,"),
  ],
});

letter("ffs-acknowledgement-letter", {
  title: "FFS Acknowledgement Letter",
  num: "18",
  recipients: EMPLOYEE,
  signature: "none",
  blocks: [
    p(DATE),
    p("To"),
    p("The HR Department"),
    p("{{entity|Company}}"),
    p("**Subject: Acknowledgement of Receipt of Full & Final Settlement**"),
    p("Dear Sir/Madam,"),
    p("I, {{name|Employee Name}}, Employee ID {{employeeId|Employee ID}}, hereby acknowledge that I have received my Full & Final Settlement from {{entity|Company}} in respect of my employment, which ended on {{lastWorkingDay|Last working day|date}}."),
    p("I further confirm that, upon receipt of the above settlement, I have no further financial claims, demands, or dues of any nature whatsoever against {{entity|Company}} arising out of or in connection with my employment or its termination."),
    p("I also confirm that I have returned all firm property, documents, equipment, and confidential information in my possession, if applicable."),
    p("This acknowledgement is executed voluntarily and without any coercion, confirming that the Full & Final Settlement has been received to my satisfaction."),
    p("Thank you for the opportunity to work with the organization."),
    p("Yours faithfully,"),
    table([["Employee ID", "{{employeeId|Employee ID}}"]]),
    sign("employee"),
  ],
});

letter("relieving-letter", {
  title: "Relieving Letter",
  num: "19",
  recipients: BOTH,
  place: false,
  blocks: [
    p("To,"),
    p("{{name|Recipient Name}}"),
    p("{{address|Address|long}}"),
    title("Relieving Letter"),
    p(DEAR),
    p("This letter is an official acknowledgement that your resignation from your position as {{position|Position}} at {{entity|Company}} was received on {{resignationDate|Resignation date|date}}. This also certifies that you have successfully completed your tenure with the firm from {{joiningDate|Tenure from|date}} to {{lastWorkingDay|Tenure to|date}}."),
    p("We hereby confirm your departure from the firm and grant you release from your duties and responsibilities as {{position|Position}}. We are pleased with the way you have performed all your duties, responsibilities, and tasks with diligence, sincerity, and utmost professionalism."),
    p("Kindly note that your full and final settlement will be made as per the firm's policy in the stipulated time."),
    p("We highly appreciate your efforts and contributions to the firm during your tenure and wish you the best in all your future endeavors."),
  ],
});

letter("letter-of-recommendation", {
  title: "Letter of Recommendation",
  num: "20",
  recipients: EMPLOYEE,
  blocks: [
    p("**Sub: Letter of Recommendation**"),
    p("To Whomsoever It May Concern"),
    p("I am pleased to write this letter of recommendation for {{name|Employee Name}}, who worked with us at {{entity|Company}} from {{joiningDate|Worked from|date}} to {{lastWorkingDay|Worked to|date}}. Having worked with {{name|Employee Name}}, I have seen their dedication and strong work ethic."),
    p("Throughout their time with us, {{name|Employee Name}} has worked with passion and dedication. They have contributed and put their heart and soul into all the tasks that were entrusted to them during their tenure as {{designation|Designation}}. They were receptive to feedback, were a great team player and consistently demonstrated an eagerness to learn and grow."),
    p("{{name|Employee Name}} is a hard-working and reliable professional who brings both discipline and commitment to their work. I was glad to mentor them and see their progress over time. I am confident that they will continue to excel in any professional environment they choose to be a part of."),
    p("Please feel free to get in touch if you require any further information."),
    p("Regards,"),
  ],
});

letter("experience-letter", {
  title: "Experience Letter",
  num: "21",
  recipients: EMPLOYEE,
  blocks: [
    title("Experience Letter / Letter of Recommendation"),
    p("To whomsoever it may concern,"),
    p("We hereby certify that {{name|Employee Name}} was employed with {{entity|Company}} as {{designation|Designation}}, from {{tenure|Tenure (start date to end date)}}."),
    p("They have done the following work:"),
    p("{{workDone|Work done, one point per line|long}}"),
    p("Throughout their tenure, {{name|Employee Name}} consistently displayed a positive attitude, willingness to learn, strong communication skills, and the ability to work effectively both independently and as part of a team. Their contributions played a valuable role in supporting the Firm's objectives."),
    p("We appreciate their dedication and wish them every success in their future professional endeavors."),
    p("Regards,"),
  ],
});

/** Keyed by route slug. */
export const LETTER_TEMPLATES: Record<string, LetterTemplate> = byKey;
