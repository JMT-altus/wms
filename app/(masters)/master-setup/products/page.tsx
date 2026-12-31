import { requireAdmin } from "@/lib/auth/current";
import { ProductMasterScreen } from "@/components/masters/product-master/screen";
import type { Query } from "@/lib/products/filters";

export const dynamic = "force-dynamic";
/** A Tally import runs from this screen. */
export const maxDuration = 60;

/**
 * Product Master, inside Admin & Master Setup: the same screen and the same
 * rows as /masters/products. It keeps its own `requireAdmin()` so the guard
 * holds on this route in its own right.
 */
export default async function ProductMastersPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireAdmin();
  return <ProductMasterScreen query={await searchParams} isAdmin path="/master-setup/products" />;
}
