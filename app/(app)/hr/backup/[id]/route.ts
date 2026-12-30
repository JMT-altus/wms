import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrCandidates, hrPolicies, hrPolicySignatures, hrRecords } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { canManageHr } from "@/lib/hr/access";
import { recordPdf } from "@/lib/hr/admin/pdf";
import { filesFor, listPeople, loadForm } from "@/lib/hr/admin/records";
import { safeName, uniqueName, zipStore, type ZipEntry } from "@/lib/hr/admin/zip";
import { rateLimitOrError } from "@/lib/rate-limit";
import { DOCUMENTS_BUCKET, getSupabaseAdmin } from "@/lib/supabase/admin";
import { fmtDate, todayYmd } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The ZIP is built in memory, so attachments are capped. */
const MAX_BYTES = 200 * 1024 * 1024;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  // Route handlers skip layouts, so the guard has to run here.
  if (!(await canManageHr(me))) return new Response("Forbidden", { status: 403 });
  if (rateLimitOrError(me.id, "write")) return new Response("Too many requests", { status: 429 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [person] = await listPeople(id);
  if (!person) return new Response("Not found", { status: 404 });

  const [records, candidates, signatures] = await Promise.all([
    db.select({ id: hrRecords.id }).from(hrRecords).where(eq(hrRecords.employeeId, id)),
    // Their interview form, from before they joined, is matched by email. A candidate can type any address into the
    // public form, so only one HR has marked as hired counts.
    db.select({ id: hrCandidates.id }).from(hrCandidates).where(and(isNull(hrCandidates.deletedAt), eq(hrCandidates.stage, "hired"), sql`lower(${hrCandidates.email}) = ${person.email.toLowerCase()}`)),
    db
      .select({ title: hrPolicies.title, version: hrPolicySignatures.version, name: hrPolicySignatures.signedName, at: hrPolicySignatures.signedAt })
      .from(hrPolicySignatures)
      .innerJoin(hrPolicies, eq(hrPolicySignatures.policyId, hrPolicies.id))
      .where(eq(hrPolicySignatures.employeeId, id)),
  ]);
  const candidateRecords = candidates.length
    ? await db.select({ id: hrRecords.id }).from(hrRecords).where(inArray(hrRecords.candidateId, candidates.map((c) => c.id)))
    : [];
  const sources = [
    ...[...records, ...candidateRecords].map((r) => ({ source: "record" as const, id: r.id })),
    ...candidates.map((c) => ({ source: "candidate" as const, id: c.id })),
  ];

  const root = safeName(`${person.name} (${person.email})`);
  const used = new Set<string>();
  const entries: ZipEntry[] = [];
  const add = (folder: string, name: string, data: Uint8Array) => entries.push({ name: uniqueName(`${root}/${folder}/${safeName(name)}`, used), data });

  for (const s of sources) {
    const form = await loadForm(s.source, s.id);
    if (!form) continue;
    const pdf = await recordPdf({ title: form.title, subtitle: `${form.person} · ${fmtDate(form.when)} · ${form.status}`, lines: form.lines });
    add(form.kind.startsWith("letter:") ? "Letters" : "Forms", `${form.title} - ${fmtDate(form.when).replace(/\//g, "-")}.pdf`, pdf);
  }
  if (signatures.length) {
    const lines = signatures.map((s) => ({ label: s.title, value: `version ${s.version}, signed "${s.name}" on ${fmtDate(s.at)}`, depth: 0 }));
    add("Forms", "Policy signatures.pdf", await recordPdf({ title: "Policy signatures", subtitle: person.name, lines }));
  }

  const files = await filesFor(sources.map((s) => s.id));
  if (files.reduce((n, f) => n + f.sizeBytes, 0) > MAX_BYTES) {
    return new Response("This person's documents are too large to bundle. Download them from their record.", { status: 413 });
  }
  const missing: string[] = [];
  const bucket = getSupabaseAdmin().storage.from(DOCUMENTS_BUCKET);
  for (const f of files) {
    const { data } = await bucket.download(f.storagePath);
    if (data) add("Documents", f.fileName, new Uint8Array(await data.arrayBuffer()));
    else missing.push(f.fileName);
  }
  if (missing.length) {
    entries.push({ name: `${root}/MISSING FILES.txt`, data: new TextEncoder().encode(`These files could not be read from storage:\n${missing.join("\n")}\n`) });
  }
  if (!entries.length) return new Response("Nothing is on file for this person yet.", { status: 404 });

  const filename = `${person.name.replace(/[^A-Za-z0-9 ._-]/g, "_") || "records"} - HR records ${todayYmd()}.zip`;
  return new Response(new Uint8Array(zipStore(entries)), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}
