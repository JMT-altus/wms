import "server-only";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { employees, hrFiles, hrPolicies, hrPolicySignatures } from "@/db/schema";
import { signedHrFileUrl } from "@/lib/hr/files";

/** What the Policies page lists beside the salary policy. Drafts and signature counts are for HR managers only. */
export async function loadPolicyHub(meId: string, canManage: boolean) {
  const rows = await db
    .select()
    .from(hrPolicies)
    .where(canManage ? ne(hrPolicies.status, "archived") : eq(hrPolicies.status, "published"))
    .orderBy(asc(hrPolicies.title));
  const firm = rows.filter((r) => r.category === "firm");
  const uploads = rows.filter((r) => r.category !== "firm" && r.status === "published");

  const [signatures, staff, files] = await Promise.all([
    firm.length
      ? db
          .select({ policyId: hrPolicySignatures.policyId, employeeId: hrPolicySignatures.employeeId, version: hrPolicySignatures.version, signedAt: hrPolicySignatures.signedAt })
          .from(hrPolicySignatures)
          .where(inArray(hrPolicySignatures.policyId, firm.map((p) => p.id)))
      : Promise.resolve([]),
    canManage ? db.select({ id: employees.id }).from(employees).where(eq(employees.isActive, true)) : Promise.resolve([]),
    uploads.length
      ? db.select().from(hrFiles).where(and(eq(hrFiles.ownerKind, "policy"), inArray(hrFiles.ownerId, uploads.map((p) => p.id))))
      : Promise.resolve([]),
  ]);
  const active = new Set(staff.map((s) => s.id));

  return {
    staffCount: active.size,
    firm: firm.map((p) => {
      const current = signatures.filter((s) => s.policyId === p.id && s.version === p.version);
      const mine = current.find((s) => s.employeeId === meId);
      return {
        id: p.id,
        title: p.title,
        description: p.description,
        body: canManage ? p.body : "",
        status: p.status as "draft" | "published",
        version: p.version,
        signedAt: mine ? mine.signedAt.toISOString() : null,
        signedCount: canManage ? current.filter((s) => active.has(s.employeeId)).length : 0,
      };
    }),
    files: await Promise.all(
      uploads.map(async (p) => {
        const f = files.find((x) => x.ownerId === p.id);
        return {
          id: p.id,
          title: p.title,
          category: p.category,
          fileName: f?.fileName ?? "",
          size: f?.sizeBytes ?? 0,
          date: p.createdAt.toISOString(),
          url: f ? await signedHrFileUrl(f.storagePath) : null,
        };
      }),
    ),
  };
}
