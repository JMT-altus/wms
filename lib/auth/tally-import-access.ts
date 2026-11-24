import "server-only";
import { getCurrentEmployee } from "@/lib/auth/current";
import { getMyFieldAccess } from "@/lib/auth/field-access";
import { canAccessModule } from "@/lib/auth/module-access";

/**
 * Who may open Tally Data Import — the import page, Sales Orders → Import and a
 * batch's page, with the import history they show — and who may import. One
 * rule, used by those pages, the Forms rail, the overview tile, the Sales Orders
 * button and every import server action, so none of them can disagree.
 *
 *  - It is all inside the Forms module (Admin → Access): no module, no import.
 *  - Importing — upload, validate, preview, match, confirm — is the sensitive
 *    Field Permission `tally.import`, resolved by the standard resolver
 *    (lib/access/field-permissions.ts): the person's Allow or Deny decides;
 *    Inherit falls to the org-wide setting, then to the default, denied. Being
 *    sensitive, neither admins nor super-admins hold it without a grant.
 *  - Holding it opens the import screens, admin or not.
 *  - Without it, an admin may still open them read-only, to view the import
 *    history, as before — unless the permission is set to Deny for that person,
 *    which closes them.
 *
 * Read per request from the signed session; nothing comes from the browser.
 */
export type TallyImportAccess = {
  /** May open the import screens and read the import history. */
  readonly open: boolean;
  /** Holds `tally.import`: may upload, validate, preview, match and import. Each server action checks again. */
  readonly canImport: boolean;
  /** `tally.import` is set to Deny for this person, rather than left to Inherit. */
  readonly deniedForPerson: boolean;
};

const CLOSED: TallyImportAccess = { open: false, canImport: false, deniedForPerson: false };

export async function getTallyImportAccess(): Promise<TallyImportAccess> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive || !(await canAccessModule("forms"))) return CLOSED;
  const decision = (await getMyFieldAccess())["tally.import"];
  const canImport = decision?.allowed === true;
  const deniedForPerson = decision?.source === "employee" && decision.allowed === false;
  return { open: canImport || (me.isAdmin && !deniedForPerson), canImport, deniedForPerson };
}

/**
 * Whether to draw a way in (the rail's row, the overview tile, the Sales Orders
 * button). A failed read shows less, never more, and never breaks the page it
 * sits on; the import screens and actions check again.
 */
export async function canOpenTallyImport(): Promise<boolean> {
  try {
    return (await getTallyImportAccess()).open;
  } catch (err) {
    console.error("[tally-import] access check for navigation failed", err instanceof Error ? err.message : err);
    return false;
  }
}
