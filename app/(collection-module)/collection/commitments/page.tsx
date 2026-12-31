import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getCollectionCapabilities, getCollectionCapability } from "@/lib/auth/capability";
import { listOwnerCommitments } from "@/lib/queries/collection-commitments";
import { CommitmentsWorkspace, type CommitmentsPopup } from "@/components/collections/commitments-workspace";
import { buildReviewRows } from "@/lib/collections/review-rows";
import { buildRows } from "@/lib/collections/derive";
import { loadCollectionParties } from "@/lib/collections/load";
import { collectionScopeFor } from "@/lib/collections/scope-server";
import { listFollowUps } from "@/lib/queries/collection-followups";
import { openClosuresFor } from "@/lib/queries/collection-closures";
import { commitmentSettlements } from "@/lib/queries/collection-commitment-payments";
import { toPaise } from "@/lib/collections/money";
import { localDateString } from "@/lib/format";

/**
 * Collection Commitments — every company with a recorded commitment: its
 * committed amount and date, collection person (Sales Coordinator), Collection
 * Amount Confirmation, the outstanding amount when the approved transaction
 * source supplies one, due dates with the Tracker's overdue colouring, and its
 * Tracker comments. Escalations have their own page (/collection/escalations);
 * nothing about them is read or shown here.
 *
 * Opening the page needs collection.commitments.page (its own explicit grant —
 * the company popup's Commitment section keys never open it, and it never opens
 * them). The commitments themselves need collection.commitments.view and are
 * read only with that proof. Recording a commitment stays in the company popup
 * (collection.commitments.edit, checked by its action).
 *
 * Rendered per request. Capabilities are checked on the server from the signed
 * session before any data is read; someone without page access gets a plain
 * "not found", so the page doesn't even confirm it exists.
 *
 * Company name → the Collection Tracker's own company popup, for Tracker users
 * (collection.view) and only for companies in their scope: the popup gets the
 * Tracker's rows (loadCollectionParties + buildRows), so it shows exactly what the
 * Tracker shows and keeps its actions and their checks.
 *
 * The list holds only PENDING commitments: a company in Collection Logs (open closure), and a commitment whose whole
 * amount has been received, are left out — so the count and the committed total are of pending ones. Nothing is
 * deleted; the history is in Collection Logs.
 *
 * Payments (migration 0148) → Payment Done, the Tracker's Collection Done (completeCollection), which also records the
 * remaining amount as received; or Partial Payment (recordPartialPayment), whose final payment makes the same move.
 * Both need collection.done.set (sensitive) and are offered only for companies in the caller's scope; the actions
 * check again.
 *
 * Comments → Edit and Delete on EVERY comment shown, for the people allotted to this page (page access plus
 * collection.commitments.view, both explicit grants only): the Tracker's controls, calling this page's actions
 * (editCommitmentComment / deleteCommitmentComment), which check both again and that the comment is one this page
 * shows. The Collection Tracker keeps its own rule (your own comments only).
 */
export const dynamic = "force-dynamic";

const NOTICE = { background: "#FFFBEB", border: "1px solid #FCD9A0", color: "#92400E" } as const;

export default async function CollectionCommitmentsPage() {
  // The page's own gate comes first: without it nothing below is read.
  if (!(await getCollectionCapability("collection.commitments.page"))) notFound();
  const viewer = await getCollectionCapability("collection.commitments.view");

  const data = await (viewer ? listOwnerCommitments(viewer) : Promise.resolve({ storageReady: true, rows: [] })).catch(() => null);
  const built = data ? await buildReviewRows({ commitments: data.rows, escalations: [] }) : null;
  if (!data || !built) {
    console.error("[collection-commitments] could not load the commitments page");
    return (
      <PageShell canView={viewer !== null}>
        <LoadError />
      </PageShell>
    );
  }

  const caps = await getCollectionCapabilities();
  const companyIds = built.rows.map((r) => r.companyId);
  // The Tracker's rows for these companies, in the caller's scope — read for the popup (Tracker users) and to know
  // where Payment Done may be offered (collection.done.set). A failure only drops the popup and the button.
  const needParties = caps["collection.view"] || caps["collection.done.set"];
  const tracker = needParties ? await trackerRowsFor(companyIds).catch(() => null) : null;
  // Which of these are settled, and what has been received. Which rows are pending depends on both, so a failed read
  // is a load error — never a paid company shown as pending, or a balance shown as unpaid.
  const settled = await Promise.all([
    openClosuresFor(companyIds),
    viewer ? commitmentSettlements(viewer, data.rows) : null,
  ]).catch(() => null);
  if (!settled) {
    console.error("[collection-commitments] could not load the payment status");
    return (
      <PageShell canView={viewer !== null}>
        <LoadError />
      </PageShell>
    );
  }
  const [logged, payments] = settled;
  const rows = built.rows.flatMap((r) => {
    if (logged.byCompany.has(r.companyId)) return [];
    if (!r.commitmentId || !payments) return [r];
    const entries = payments.payments.get(r.commitmentId) ?? [];
    const received = entries.reduce((s, p) => s + toPaise(p.amount), 0n);
    if (payments.paidDone.has(r.commitmentId) || (r.amount !== null && received >= toPaise(r.amount))) return [];
    return [{ ...r, payments: entries }];
  });
  const popup: CommitmentsPopup | null =
    caps["collection.view"] && tracker
      ? {
          rows: tracker.rows,
          storageReady: tracker.storageReady,
          transactionSource: tracker.transactionSource,
          canSeeCommitments: caps["collection.commitments.view"],
          canEditCommitments: caps["collection.commitments.edit"],
          canWriteFollowUps: caps["collection.followup.write"],
        }
      : null;
  // No Collection Logs storage = nothing to move into, so no payment controls.
  const markableIds = caps["collection.done.set"] && tracker && logged.storageReady ? tracker.rows.map((r) => r.masterId).filter((id): id is string => !!id) : [];

  const notices = [
    !viewer && "You can open this page, but seeing commitments needs the company popup's \"Commitment Section: View\" permission. Ask an administrator (Field Permissions).",
    !data.storageReady && "Commitment storage isn't set up yet (migration 0114 is pending).",
    payments && !payments.storageReady && "Partial payments aren't available yet (payment storage, migration 0148, is pending).",
    !built.followUpsReady && "Tracker comments aren't available yet (follow-up storage, migration 0110, is pending).",
  ].filter((n): n is string => Boolean(n));

  return (
    <PageShell canView={viewer !== null}>
      {notices.map((n) => (
        <p key={n} role="status" className="mb-3 rounded-lg px-3 py-2 text-[12.5px] font-semibold" style={NOTICE}>
          {n}
        </p>
      ))}
      <CommitmentsWorkspace
        rows={rows}
        today={localDateString("Asia/Kolkata")}
        showCommitments={viewer !== null}
        emptyMessage="No commitments recorded yet. Record one from a party's popup in the Collection Tracker."
        popup={popup}
        markableIds={markableIds}
        paymentStorageReady={payments?.storageReady === true}
        // Edit / Delete on every comment for the page's allotted people: page access (checked above) and the commitments
        // (viewer). The actions check both again from the signed session.
        canEditComments={viewer !== null}
      />
    </PageShell>
  );
}

/**
 * The Collection Tracker's own rows (the same loader, scope and follow-ups the Tracker page uses) for the companies
 * listed here. A company outside the caller's scope is never returned, so it gets neither the popup nor Payment Done.
 */
async function trackerRowsFor(companyIds: string[]) {
  const wanted = new Set(companyIds);
  const [loaded, followUps] = await Promise.all([loadCollectionParties(await collectionScopeFor()), listFollowUps()]);
  const parties = loaded.parties.filter((p) => p.masterId !== undefined && wanted.has(p.masterId));
  return { rows: buildRows(parties, followUps.entries), storageReady: followUps.storageReady, transactionSource: loaded.transactions };
}

function PageShell({ canView, children }: { canView: boolean; children: ReactNode }) {
  return (
    <div>
      <header className="mb-4">
        <div
          role="heading"
          aria-level={1}
          className="text-ink-strong"
          style={{ fontFamily: "var(--font-display), system-ui, sans-serif", fontWeight: 800, fontSize: 24, letterSpacing: "-0.02em", lineHeight: 1.15 }}
        >
          Collection Commitments
        </div>
        <p className="mt-1 text-[14px] text-ink-subtle">
          Recorded commitments, with the reporting collection person, confirmation, due dates and Tracker comments. Visible only to people granted access.
          {canView ? " Record a commitment from the company's popup in the Collection Tracker." : ""}
        </p>
      </header>
      {children}
    </div>
  );
}

function LoadError() {
  return (
    <p role="alert" className="rounded-lg px-3 py-3 text-[13.5px] font-semibold" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C" }}>
      This page could not be loaded. Nothing has been changed — please reload in a moment. If it keeps happening, tell an administrator.
    </p>
  );
}
