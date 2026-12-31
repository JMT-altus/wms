/** Category name → id for spreadsheet uploads. A name two categories share is left out, never guessed. */
export function categoryIdsByName(rows: { id: string; name: string }[]): Map<string, string> {
  const seen = new Map<string, string | null>();
  for (const r of rows) {
    const k = r.name.trim().toLowerCase();
    seen.set(k, seen.has(k) ? null : r.id);
  }
  return new Map([...seen].filter((e): e is [string, string] => e[1] !== null));
}
