import { redirect } from "next/navigation";
import type { Route } from "next";

/**
 * Customer Master moved to Admin & Master Setup. This old address only forwards there, so bookmarks and old links keep
 * working; the new page applies the same checks (the Forms module and admin).
 */
export default function CustomerMasterMovedPage() {
  redirect("/master-setup/customer-master" as Route);
}
