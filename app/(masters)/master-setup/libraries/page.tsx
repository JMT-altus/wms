import { requireAdmin } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { listKycDropdowns } from "@/lib/queries/client-kyc";
import {
  findOverlappingSlabs,
  listIncentiveSlabs,
  listLookupItems,
} from "@/lib/queries/master-data";
import { LibrariesManager } from "@/components/admin/master/libraries-manager";
import { MasterPageHead } from "@/components/admin/master/page-head";

export const dynamic = "force-dynamic";

export default async function LibrariesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireAdmin();
  // The Client Master DD section holds the Client KYC form's lists, so it needs the Forms module on top of admin —
  // the same rule its save actions check. Without it the section is not offered and its lists are not read.
  const [{ tab }, canKyc] = await Promise.all([searchParams, canAccessModule("forms")]);
  const [lookups, slabs, kycLists] = await Promise.all([
    listLookupItems(),
    listIncentiveSlabs(),
    canKyc ? listKycDropdowns() : null,
  ]);

  // Computed on the server so the warning can't disagree with the data.
  const overlaps = findOverlappingSlabs(slabs).map(
    ([a, b]) =>
      [
        a.label ?? `${a.overdueFromDays}–${a.overdueToDays ?? "\u221E"}`,
        b.label ?? `${b.overdueFromDays}–${b.overdueToDays ?? "\u221E"}`,
      ] as [string, string],
  );

  return (
    <div>
      <MasterPageHead
        eyebrow="Admin & Master Setup"
        title="System Libraries"
        lede={
          <>
            Dropdown options and incentive slabs, editable without a developer. {lookups.length}{" "}
            options · {slabs.length} slabs.
          </>
        }
      />
      <LibrariesManager
        lookups={lookups}
        slabs={slabs}
        overlaps={overlaps}
        kycLists={kycLists}
        initialTab={tab}
      />
    </div>
  );
}
