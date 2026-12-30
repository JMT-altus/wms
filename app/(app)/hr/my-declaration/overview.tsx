import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrFiles, hrRecords } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { signedHrFileUrl } from "@/lib/hr/files";
import { loadStaff } from "@/lib/hr/self/data";
import { fmtDate } from "@/lib/dates";
import { badge, badgeTone, card, td, th } from "@/components/hr/ui";
import { UploadSigned } from "./controls";

/** HR's view: who has confirmed on screen, whose signed scan is on file, and the upload for it. */
export async function DeclarationOverview() {
  await requireHrManagerPage();
  const [staff, records] = await Promise.all([loadStaff(), db.select().from(hrRecords).where(eq(hrRecords.kind, "declaration"))]);
  const files = records.length
    ? await db.select().from(hrFiles).where(inArray(hrFiles.ownerId, records.map((r) => r.id)))
    : [];
  const rows = await Promise.all(
    staff
      .filter((s) => s.isActive)
      .map(async (s) => {
        const record = records.find((r) => r.employeeId === s.id);
        const latest = files
          .filter((f) => f.ownerKind === "record" && f.ownerId === record?.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return {
          ...s,
          agreedAt: (record?.data.agreedAt as string | undefined) ?? null,
          signedAt: record?.status === "submitted" ? record.submittedAt : null,
          url: latest ? await signedHrFileUrl(latest.storagePath) : null,
        };
      }),
  );
  const signed = rows.filter((r) => r.signedAt).length;

  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4 sm:p-5">
        <div>
          <h2 className="text-[15px] font-bold text-ink-strong">Who has signed</h2>
          <p className="text-[13px] text-ink-muted">{signed} of {rows.length} signed copies on file.</p>
        </div>
        <div className="h-2 w-full max-w-[260px] overflow-hidden rounded-full bg-[#E8EEF4]" role="img" aria-label={`${signed} of ${rows.length} signed`}>
          <div className="h-full rounded-full bg-[#009CC8]" style={{ width: `${rows.length ? (signed / rows.length) * 100 : 0}%` }} />
        </div>
      </div>
      <div className="table-scroll overflow-x-auto border-t border-[#E1E6EB]">
        <table className="w-full min-w-[640px]">
          <thead>
            <tr><th className={th}>Employee</th><th className={th}>Confirmed on screen</th><th className={th}>Signed copy</th><th className={th}>File the scan</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="transition-colors hover:bg-[#F8FCFF]">
                <td className={td}><span className="font-semibold">{r.name}</span><div className="text-[12px] text-ink-subtle">{r.department}</div></td>
                <td className={td}>{r.agreedAt ? fmtDate(r.agreedAt) : "-"}</td>
                <td className={td}>
                  <span className={`${badge} ${r.signedAt ? badgeTone.green : badgeTone.amber}`}>{r.signedAt ? `Filed ${fmtDate(r.signedAt)}` : "Pending"}</span>
                  {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="ml-2 text-[13px] font-semibold text-[#2441BA] underline-offset-2 hover:underline">View</a>}
                </td>
                <td className={td}><UploadSigned employeeId={r.id} name={r.name} replace={Boolean(r.signedAt)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
