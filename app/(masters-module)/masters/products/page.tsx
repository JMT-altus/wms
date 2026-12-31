import { getCurrentEmployee } from "@/lib/auth/current";
import { ProductMasterScreen } from "@/components/masters/product-master/screen";
import type { Query } from "@/lib/products/filters";

export const dynamic = "force-dynamic";

/**
 * Product Master in the Masters module (the layout checks the module grant).
 * Category, SKU and import controls show only to admins, who alone may use them.
 */
export default async function ProductMasterPage({ searchParams }: { searchParams: Promise<Query> }) {
  const me = await getCurrentEmployee();
  return <ProductMasterScreen query={await searchParams} isAdmin={!!me?.isAdmin} path="/masters/products" />;
}
