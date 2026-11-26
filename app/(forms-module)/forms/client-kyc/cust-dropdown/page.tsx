import { redirect } from "next/navigation";
import type { Route } from "next";

/**
 * Client Master DD moved to Admin & Master Setup → System Libraries. This old address only forwards there, so bookmarks
 * and old links keep working; the screen itself (components/forms/cust-dropdown-master.tsx) and its actions are the
 * same, and Master Setup applies its own access checks.
 */
export default function CustDropdownMovedPage() {
  redirect("/master-setup/libraries?tab=client-master-dd" as Route);
}
