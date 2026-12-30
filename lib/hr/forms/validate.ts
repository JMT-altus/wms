import type { FieldSpec, FormSpec, FormValues, SectionSpec } from "./types";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const rowsOf = (values: FormValues, key: string): Record<string, string>[] =>
  Array.isArray(values[key]) ? (values[key] as Record<string, string>[]) : [];

export function isVisible(f: FieldSpec, scope: Record<string, unknown>): boolean {
  return !f.showIf || str(scope[f.showIf.key]) === f.showIf.equals;
}

/** File answers are stored as the uploaded file's id, so "answered" is the same test as any other field. */
function scopes(section: SectionSpec, values: FormValues): Record<string, unknown>[] {
  if (!section.repeat) return [values];
  const rows = rowsOf(values, section.repeat.key);
  const min = section.repeat.min ?? 0;
  return rows.length >= min ? rows : [...rows, ...Array.from({ length: min - rows.length }, () => ({}))];
}

export function missingIn(section: SectionSpec, values: FormValues): string[] {
  const out: string[] = [];
  for (const scope of scopes(section, values)) {
    for (const f of section.fields) {
      if (f.required && !f.compute && isVisible(f, scope) && !str(scope[f.key]).trim()) out.push(f.label);
    }
  }
  return out;
}

export function progressOf(spec: FormSpec, values: FormValues): number {
  let total = 0;
  let done = 0;
  for (const s of spec.sections) {
    for (const scope of scopes(s, values)) {
      for (const f of s.fields) {
        if (!f.required || f.compute || !isVisible(f, scope)) continue;
        total++;
        if (str(scope[f.key]).trim()) done++;
      }
    }
  }
  return total === 0 ? 100 : Math.round((done / total) * 100);
}

/** Keep only answers the spec declares, as bounded strings. Use on everything a client sends before storing it. */
export function sanitizeValues(spec: FormSpec, input: unknown): FormValues {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const clean = (fields: readonly FieldSpec[], from: Record<string, unknown>) => {
    const row: Record<string, string> = {};
    for (const f of fields) {
      const v = from[f.key];
      if (typeof v === "string" && v !== "") row[f.key] = v.slice(0, f.type === "textarea" ? 10_000 : 500);
    }
    return row;
  };
  const out: FormValues = {};
  for (const s of spec.sections) {
    if (s.repeat) {
      const rows = Array.isArray(src[s.repeat.key]) ? (src[s.repeat.key] as unknown[]).slice(0, s.repeat.max ?? 20) : [];
      out[s.repeat.key] = rows.map((r) => clean(s.fields, (r && typeof r === "object" ? r : {}) as Record<string, unknown>));
    } else {
      Object.assign(out, clean(s.fields, src));
    }
  }
  return out;
}
