import { asc, eq } from "drizzle-orm";
import { HrPage } from "@/components/hr/page-shell";
import { AssetRegister } from "@/components/hr/admin/asset-register";
import { db } from "@/lib/db";
import { hrAssets, hrFiles } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { signedHrFileUrl } from "@/lib/hr/files";
import { listPeople } from "@/lib/hr/admin/records";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireHrManagerPage();
  const [assets, files, people] = await Promise.all([
    db.select().from(hrAssets).orderBy(asc(hrAssets.seq)),
    db.select().from(hrFiles).where(eq(hrFiles.ownerKind, "asset")),
    listPeople(),
  ]);
  const links = await Promise.all(files.map(async (f) => ({ ownerId: f.ownerId, field: f.field, name: f.fileName, url: await signedHrFileUrl(f.storagePath) })));
  const names = new Map(people.map((p) => [p.id, p.name]));
  return (
    <HrPage title="Asset Register" subtitle="Laptops, phones, licences and everything else the firm owns, and who has it.">
      <AssetRegister
        people={people.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name }))}
        assets={assets.map(({ passwordEncrypted, createdAt: _c, updatedAt: _u, createdById: _b, seq: _s, ...a }) => ({
          ...a,
          warrantyTill: a.warrantyTill ?? "",
          issuedToId: a.issuedToId ?? "",
          issuedTo: a.issuedToId ? (names.get(a.issuedToId) ?? "") : "",
          hasPassword: Boolean(passwordEncrypted),
          files: links.filter((f) => f.ownerId === a.id),
        }))}
      />
    </HrPage>
  );
}
