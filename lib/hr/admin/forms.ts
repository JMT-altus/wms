/** Names and plain-text rendering for stored HR records (`hrRecords.kind`) and candidate forms. */
import type { FormSpec } from "@/lib/hr/forms/types";
import { EXIT_SECTIONS } from "@/lib/hr/exit";
import { POST_APPOINTMENT_SECTIONS } from "@/lib/hr/post-appointment";
import { POST_INTERVIEW_SECTIONS } from "@/lib/hr/post-interview";
import { DURING_EMPLOYMENT_SECTIONS } from "@/lib/hr/during-employment";
import { APPRAISAL_LETTER_SECTIONS } from "@/lib/hr/appraisal-letters";
import { ONBOARDING_SPEC } from "@/lib/hr/self/onboarding-spec";
import { HANDOVER_SPEC, INTERVIEW_SPEC } from "@/lib/hr/self/exit-spec";
import { INTERVIEW_FORM } from "@/lib/hr/candidates/form";

const KINDS: Record<string, { form: string; section: string; href?: string }> = {
  onboarding: { form: "Onboarding Form", section: "Post-Appointment", href: "/hr/post-appointment/onboarding-form" },
  declaration: { form: "Declaration", section: "During Employment", href: "/hr/during-employment/declaration-status" },
  exit_interview: { form: "Exit Interview", section: "Exit", href: "/hr/exit/exit-interview-handover" },
  handover: { form: "Handover Clearance", section: "Exit", href: "/hr/exit/exit-interview-handover" },
  appraisal: { form: "Appraisal", section: "Appraisal Letters", href: "/hr/appraisal-letters/appraisal" },
  kpi: { form: "KPI", section: "KPI Management", href: "/hr/kpi" },
  person_file: { form: "HR File Checklist", section: "HR Record" },
  candidate: { form: "Candidate Interview Form", section: "Pre-Interview" },
};

const LETTER_GROUPS = [
  ["Post-Interview", POST_INTERVIEW_SECTIONS],
  ["Post-Appointment", POST_APPOINTMENT_SECTIONS],
  ["During Employment", DURING_EMPLOYMENT_SECTIONS],
  ["Appraisal Letters", APPRAISAL_LETTER_SECTIONS],
  ["Exit", EXIT_SECTIONS],
] as const;

export function describeKind(kind: string): { form: string; section: string; href?: string } {
  if (KINDS[kind]) return KINDS[kind];
  if (kind.startsWith("letter:")) {
    const slug = kind.slice(7);
    for (const [section, list] of LETTER_GROUPS) {
      const hit = list.find((s) => s.slug === slug);
      if (hit) return { form: hit.label, section };
    }
    return { form: humanizeKey(slug), section: "Letters" };
  }
  return { form: humanizeKey(kind), section: "Other" };
}

const SPECS: Record<string, FormSpec> = {
  onboarding: ONBOARDING_SPEC,
  exit_interview: INTERVIEW_SPEC,
  handover: HANDOVER_SPEC,
  candidate: INTERVIEW_FORM,
};

/** The question wording for a kind's stored keys, where the form is declared as a spec. */
export function labelsFor(kind: string): ReadonlyMap<string, string> {
  return new Map(SPECS[kind]?.sections.flatMap((s) => s.fields.map((f) => [f.key, f.label] as const)) ?? []);
}

export function humanizeKey(key: string): string {
  const s = key.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : key;
}

export interface Line {
  label: string;
  value: string;
  depth: number;
}

/**
 * A record's saved answers as labelled lines, whatever its shape. `names` swaps stored file ids for file names.
 * Empty answers are dropped. A letter is its own text.
 */
export function dataLines(
  data: Record<string, unknown>,
  names: ReadonlyMap<string, string> = new Map(),
  labels: ReadonlyMap<string, string> = new Map(),
): Line[] {
  if (typeof data.text === "string" && data.text) {
    return [{ label: "", value: data.text, depth: 0 }, ...(typeof data.emailedTo === "string" ? [{ label: "Emailed to", value: data.emailedTo, depth: 0 }] : [])];
  }
  const out: Line[] = [];
  const walk = (label: string, value: unknown, depth: number) => {
    if (value === null || value === undefined || value === "") return;
    if (Array.isArray(value)) {
      if (!value.length) return;
      if (value.every((v) => typeof v !== "object")) {
        out.push({ label, value: value.map((v) => names.get(String(v)) ?? String(v)).join(", "), depth });
        return;
      }
      value.forEach((v, i) => walk(`${label} ${i + 1}`, v, depth));
    } else if (typeof value === "object") {
      const at = out.length;
      for (const [k, v] of Object.entries(value)) walk(labels.get(k) ?? humanizeKey(k), v, depth + 1);
      if (out.length > at) out.splice(at, 0, { label, value: "", depth });
    } else {
      const text = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);
      out.push({ label, value: names.get(text) ?? text, depth });
    }
  };
  // Keys starting "_" are bookkeeping (when the form was started and sent), not answers.
  for (const [k, v] of Object.entries(data)) if (!k.startsWith("_")) walk(labels.get(k) ?? humanizeKey(k), v, 0);
  return out;
}

export function linesToText(lines: readonly Line[]): string {
  return lines
    .map((l) => `${"  ".repeat(l.depth)}${l.label ? `${l.label}: ` : ""}${l.value}`.trimEnd())
    .join("\n");
}
