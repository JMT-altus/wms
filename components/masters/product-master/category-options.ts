import type { CategoryRow } from "@/lib/queries/master-data";

/** Depth-prefixed labels so the parent picker reads as a tree in a flat select. */
export function indentedCategories(categories: CategoryRow[]) {
  const byParent = new Map<string | null, CategoryRow[]>();
  for (const c of categories) {
    const k = c.parentId ?? null;
    byParent.set(k, [...(byParent.get(k) ?? []), c]);
  }
  const out: { id: string; label: string }[] = [];
  const walk = (parent: string | null, depth: number) => {
    if (depth > 10) return;
    for (const c of byParent.get(parent) ?? []) {
      out.push({ id: c.id, label: `${"— ".repeat(depth)}${c.name}` });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
