/** Declarative multi-section forms, rendered by components/hr/spec-form.tsx and validated on both sides. */
export type FieldType = "text" | "textarea" | "number" | "date" | "email" | "phone" | "select" | "pills" | "yesno" | "file";

export interface FieldSpec {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly string[];
  hint?: string;
  placeholder?: string;
  /** Show (and require) only when another answer in the same section or row equals this. */
  showIf?: { key: string; equals: string };
  /** Full width. */
  wide?: boolean;
  /** Read-only value worked out from the other answers. */
  compute?: (values: Record<string, string>) => string;
}

export interface SectionSpec {
  id: string;
  title: string;
  hint?: string;
  fields: readonly FieldSpec[];
  /** A list of identical cards, stored as an array under `key`. */
  repeat?: { key: string; itemLabel: string; addLabel: string; min?: number; max?: number };
}

export interface FormSpec {
  sections: readonly SectionSpec[];
}

export type FormValues = Record<string, unknown>;
