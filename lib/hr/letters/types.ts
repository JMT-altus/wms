/**
 * A letter is data: blocks of text with `{{key|Placeholder|type}}` blanks that the person issuing it fills in.
 * type: text (default) · date · long · department · employee. `**bold**` is supported.
 * Keys prefilled from the chosen recipient: name, address, designation, position, department, employeeId, phone,
 * email, managerName. Always available: entity (paying entity), today.
 */
export type LetterBlock =
  | { t: "p"; text: string }
  | { t: "h"; text: string }
  | { t: "title"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "table"; rows: string[][]; head?: string[] }
  /** Print-name / date / signature lines for the person signing. */
  | { t: "sign"; who: string };

export interface LetterTemplate {
  /** The route slug. */
  key: string;
  title: string;
  /** Printed number, e.g. "1A" or "17". */
  num?: string;
  recipients: ReadonlyArray<"candidate" | "employee">;
  /** "none" prints no company signature block. */
  signature?: "standard" | "none";
  place?: boolean;
  /** Shows the CTC calculator, which fills ctcAnnual, ctcMonthly and the salary break-up blanks. */
  ctcCalculator?: boolean;
  blocks: LetterBlock[];
}
