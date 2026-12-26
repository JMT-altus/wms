/**
 * How two Customer Master records are recognised as "the same" — one place,
 * so the bulk import, the duplicate badges and the edit warnings can never
 * disagree about it.
 *
 * Pure: no database, safe in the browser and on the server.
 */

/**
 * The company-name key the import has always matched on: case, spaces and
 * punctuation ignored ("ABC Engineering Pvt. Ltd." = "abc engineering pvt
 * ltd"). Kept exactly as it was: a match means "this company is already
 * there", and it must never create the same company twice.
 *
 * A name with no letters or digits at all ("—") falls back to its trimmed,
 * lower-cased text, so two such names are not all read as one company.
 */
export function companyKey(name: string | null | undefined): string {
  const raw = (name ?? "").trim();
  const key = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  return key || raw.toLowerCase();
}

/**
 * A GSTIN with every space taken out, in capitals — or null when blank.
 * "24 aaaaa0000a1z5" and "24AAAAA0000A1Z5" are the same registration.
 */
export function gstinKey(gstin: string | null | undefined): string | null {
  const key = (gstin ?? "").replace(/\s+/g, "").toUpperCase();
  return key || null;
}

/** Company-form words at the end of a name that do not tell two companies apart. */
const COMPANY_FORM_WORDS = new Set(["pvt", "private", "p", "ltd", "limited"]);

/** A placeholder word, like the "XXX" an old register puts before or after a name. */
const PLACEHOLDER = /^x{3,}$/;

/**
 * The looser key behind the amber "Possible duplicate" badge — or null when
 * nothing is left to compare.
 *
 * Ignores, on top of what `companyKey` ignores (case, spaces, punctuation):
 *   - bracketed text: "ABC Steel (Surat)" = "ABC Steel";
 *   - a leading or trailing "XXX": "XXX ABC Steel XXX" = "ABC Steel";
 *   - the company form at the end — Pvt / Private / P. and Ltd / Limited:
 *     "ABC Steel Pvt. Ltd." = "ABC Steel Private Limited" = "ABC Steel P Ltd"
 *     = "ABC Steel".
 *
 * Only a flag for a person to look at: nothing is merged, skipped or blocked
 * on it. The import's own "already saved" match stays `companyKey`.
 *
 * `dropDebitCredit` (the Vendor Master's) also ignores a trailing "CR" or "DR",
 * which Tally ledger names often carry: "ABC Steel CR" = "ABC Steel". Off by
 * default, so the Customer Master's key is exactly what it was.
 */
export function possibleDuplicateKey(
  name: string | null | undefined,
  opts: { dropDebitCredit?: boolean } = {},
): string | null {
  let s = (name ?? "").toLowerCase();
  // Bracketed text, innermost first, so "(a (b))" goes too; then an unclosed
  // bracket to the end of the name.
  for (let i = 0; i < 4; i++) s = s.replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, " ");
  s = s.replace(/[([{].*$/, " ");
  const words = s.split(/[^a-z0-9]+/).filter(Boolean);
  while (words.length > 0 && PLACEHOLDER.test(words[0]!)) words.shift();
  while (words.length > 0 && PLACEHOLDER.test(words[words.length - 1]!)) words.pop();
  // Keep at least one word: a company called just "Limited" is still a name.
  const ignorable = (w: string) => COMPANY_FORM_WORDS.has(w) || (opts.dropDebitCredit === true && (w === "cr" || w === "dr"));
  while (words.length > 1 && ignorable(words[words.length - 1]!)) words.pop();
  const key = words.join("");
  return key || null;
}
