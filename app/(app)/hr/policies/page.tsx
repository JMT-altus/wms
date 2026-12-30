import { CheckCircle2, FileText, FileX } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { badge, badgeTone, btnSecondary, card, td, th } from "@/components/hr/ui";
import { PolicyUploadForm } from "@/components/salary/policy-upload-form";
import { PolicyHub } from "@/components/hr/admin/policy-hub";
import { PolicyLibrary, type PolicyCardData } from "@/components/hr/policy-library";
import { SignaturePad } from "@/components/salary/signature-pad";
import { requireUser } from "@/lib/auth/current";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import {
  getCurrentPolicy,
  getMyConsent,
  listConsentStatus,
} from "@/lib/queries/salary-policy";
import { canManageHr } from "@/lib/hr/access";
import { loadPolicyHub } from "@/lib/hr/admin/policies";
import { hrSchemaReady } from "@/lib/hr/schema-ready";

export const dynamic = "force-dynamic";


export default async function SalaryPolicyPage() {
  const me = await requireUser();
  const policy = await getCurrentPolicy();

  const [myConsent, consentStatus] = await Promise.all([
    policy ? getMyConsent(me.id, policy.version) : Promise.resolve(null),
    policy && me.isAdmin ? listConsentStatus(policy.version) : Promise.resolve([]),
  ]);

  const canManage = await canManageHr(me);
  // Firm policies and uploaded files live in the 0147 tables; until those exist the salary policy still works.
  const hubReady = await hrSchemaReady();
  const hub = hubReady ? await loadPolicyHub(me.id, canManage) : null;

  // The current salary policy, with the viewer's own acknowledgement of it,
  // leads the firm policy cards.
  const cards: PolicyCardData[] = policy
    ? [
        {
          id: policy.id,
          title: "Salary Policy",
          subtitle: `Version ${policy.version} · Published ${fmtDate(policy.createdAt)}`,
          version: policy.version,
          fileName: policy.storagePath.split("/").pop() ?? "",
          downloadUrl: policy.url,
          signed: myConsent ? { label: `Signed · ${fmtDate(myConsent.signedAt)}` } : null,
          signHref: "#policy-document",
        },
      ]
    : [];

  return (
    <HrPage title="Policies" subtitle="Read the firm's policies, sign the ones that need your acknowledgement, and find the files that go with them.">

          {hub ? <PolicyHub salary={cards} canManage={canManage} {...hub} /> : <PolicyLibrary policies={cards} />}

          {/* The one publishing entry point, admins only. The server action
              re-checks admin on every call; this only decides who sees the form. */}
          {me.isAdmin ? <PolicyUploadForm compact={Boolean(policy)} /> : null}

          {!policy ? (
            // Nothing published yet: say so, in the document area's own place.
            <section className={`${card} px-6 py-16 text-center max-md:py-12`}>
              <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#E3F1FF] text-[#2441BA]"><FileX size={28} strokeWidth={1.7} /></span>
              <h2 className="mt-3 text-[16px] font-bold text-ink-strong">No policy documents available</h2>
              <p className="mt-1 text-[13.5px] text-ink-muted">
                Select a policy to read it here. Nothing has been published yet.
              </p>
            </section>
          ) : (
            <div id="policy-document" className="flex flex-col gap-5 scroll-mt-[calc(var(--app-header-h)+16px)]">
              {/* The policy document */}
              <section className={`${card} p-4 sm:p-6`}>
                <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
                  <div className="flex items-center gap-2">
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#E3F1FF] text-[#2441BA]"><FileText size={17} strokeWidth={2.2} /></span>
                    <h2 className="text-[16px] font-bold text-ink-strong">
                      Policy document · {policy.version}
                    </h2>
                  </div>
                  {policy.url ? (
                    <a
                      href={policy.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={btnSecondary}
                    >
                      Open PDF
                    </a>
                  ) : (
                    <span className="text-[13px] text-ink-subtle">PDF link unavailable</span>
                  )}
                </div>
                {policy.url ? (
                  <iframe
                    src={policy.url}
                    title={`Salary policy ${policy.version}`}
                    className="w-full rounded-xl border border-[#E1E6EB] bg-[#F5F8FC]"
                    style={{ height: "min(640px, 72dvh)" }}
                  />
                ) : null}
              </section>

              {/* Consent status / sign */}
              {myConsent ? (
                <div className="flex items-center gap-3 rounded-2xl border border-[#B8E0F3] bg-[#F2F9FF] p-4 sm:p-5">
                  <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-[#DFEFFF] text-[#00617E]"><CheckCircle2 size={22} strokeWidth={2.2} /></span>
                  <div>
                    <p className="text-[15px] font-bold text-ink-strong">
                      You have acknowledged this policy
                    </p>
                    <p className="text-[13px] text-ink-subtle mt-0.5">
                      Signed {fmtDateTime(myConsent.signedAt)} ({myConsent.signatureKind === "draw" ? "drawn" : "uploaded"} signature)
                    </p>
                  </div>
                </div>
              ) : (
                <SignaturePad />
              )}

              {/* Admin tools */}
              {me.isAdmin ? (
                <>
                  <section className={`${card} overflow-hidden`}>
                    <div className="border-b border-[#E1E6EB] px-4 py-4 sm:px-6">
                      <h2 className="text-[16px] font-bold text-ink-strong">Consent overview</h2>
                      <p className="text-[13px] text-ink-subtle mt-0.5">
                        {consentStatus.filter((r) => r.consented).length} of {consentStatus.length}{" "}
                        active employees have acknowledged {policy.version}.
                      </p>
                      <div
                        role="progressbar"
                        aria-label="Employees who have acknowledged this policy"
                        aria-valuemin={0}
                        aria-valuemax={consentStatus.length}
                        aria-valuenow={consentStatus.filter((r) => r.consented).length}
                        className="mt-3 h-2 overflow-hidden rounded-full bg-[#E8EEF4]"
                      >
                        <div className="h-full rounded-full bg-[#009CC8]" style={{ width: `${consentStatus.length ? (consentStatus.filter((r) => r.consented).length / consentStatus.length) * 100 : 0}%` }} />
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[420px]">
                        <thead>
                          <tr>
                            <th scope="col" className={`${th} !rounded-none sm:!px-6`}>Employee</th>
                            <th scope="col" className={`${th} !rounded-none`}>Status</th>
                            <th scope="col" className={`${th} !rounded-none !text-right sm:!px-6`}>Signed at</th>
                          </tr>
                        </thead>
                        <tbody>
                          {consentStatus.map((r) => (
                            <tr key={r.employeeId} className="transition-colors hover:bg-[#F8FCFF]">
                              <td className={`${td} font-medium sm:!px-6`}>{r.name}</td>
                              <td className={td}>
                                <span className={`${badge} ${r.consented ? badgeTone.green : badgeTone.amber}`}>{r.consented ? "Signed" : "Pending"}</span>
                              </td>
                              <td className={`${td} text-right tabular-nums !text-ink-soft sm:!px-6`}>
                                {r.signedAt ? fmtDateTime(r.signedAt) : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              ) : null}
            </div>
          )}
    </HrPage>
  );
}
