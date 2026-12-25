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
