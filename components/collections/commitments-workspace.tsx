"use client";

import * as React from "react";
import type { PartyRow } from "@/lib/collections/derive";
import type { TransactionSourceInfo } from "@/lib/collections/source";
import { CommitmentsTable, type CommitmentView } from "@/components/collections/commitments-table";
import { PartyDetailDialog } from "@/components/collections/party-detail-dialog";
import { markRowStyle, useMarkRunner } from "@/components/collections/mark-controls";

/**
 * The Commitments page's interactive part: the commitments table, the Collection Tracker's own company popup
 * (PartyDetailDialog, the same component and props the Tracker uses), and Payment Done — the Tracker's Collection
 * Done, run through the Tracker's own runner (confirmation first, one request at a time, toast, refresh) and action
 * (completeCollection: collection.done.set and the caller's scope checked again), which moves the company to
 * Collection Logs with the same closure as the Tracker's — recorded as done from the Commitments page.
 *
 * Nothing here decides who may do what: the page passes the popup's rows only to Tracker users and only for
 * companies in their scope, and `markableIds` only for holders of collection.done.set within that scope.
 */
export interface CommitmentsPopup {
  /** The Tracker's rows (buildRows) for the listed companies in the caller's scope. */
  rows: PartyRow[];
  storageReady: boolean;
  transactionSource?: TransactionSourceInfo;
  canSeeCommitments: boolean;
  canEditCommitments: boolean;
  canWriteFollowUps: boolean;
}

export function CommitmentsWorkspace({
  rows,
  today,
  showCommitments,
  emptyMessage,
  popup,
  done,
  markableIds,
  canEditComments = false,
}: {
  rows: CommitmentView[];
  today: string;
  showCommitments: boolean;
  emptyMessage: string;
  /** null = no popup (not a Tracker user, or the Tracker data couldn't be read). */
  popup: CommitmentsPopup | null;
  /** Companies in Collection Logs by id — why, when and who (their open closure); null = Logs storage not ready (no payment status shown). */
  done: Record<string, { label: string; at: Date; byName: string | null }> | null;
  /** Companies the caller may mark Payment Done (collection.done.set, in scope, not in Logs); empty = no button. */
  markableIds: string[];
  /**
   * Edit / Delete on every comment shown (the page's allotted people: collection.commitments.page with
   * collection.commitments.view, decided on the server and checked again by the actions); false = read-only.
   */
  canEditComments?: boolean;
}) {
  const [openId, setOpenId] = React.useState<string | null>(null);
  const partyById = React.useMemo(() => new Map((popup?.rows ?? []).filter((r) => r.masterId).map((r) => [r.masterId!, r])), [popup]);
  const openable = React.useMemo(() => new Set(partyById.keys()), [partyById]);
  const markable = React.useMemo(() => new Set(markableIds), [markableIds]);  const { run, pending, dialog } = useMarkRunner({ origin: "commitments" });
  const open = openId ? (partyById.get(openId) ?? null) : null;

  return (
    <>
      <CommitmentsTable
        rows={rows}
        today={today}
        showCommitments={showCommitments}
        showEscalations={false}
        canClose={false}
        emptyMessage={emptyMessage}
        onOpenCompany={popup ? setOpenId : undefined}
        openableCompanyIds={popup ? openable : undefined}
        payment={
          done
            ? {
                done,
                canMark: (id) => markable.has(id),
                onMark: (r) => run([{ id: r.companyId, name: r.companyName }], "done", true),
                pending,
                doneStyle: markRowStyle("done") ?? {},
              }
            : undefined
        }
        canEditComments={canEditComments}
      />
      {popup && (
        <PartyDetailDialog
          key={open?.partyName ?? "closed"}
          row={open}
          today={today}
          storageReady={popup.storageReady}
          transactionSource={popup.transactionSource}
          canSeeCommitments={popup.canSeeCommitments}
          canEditCommitments={popup.canEditCommitments}
          canWriteFollowUps={popup.canWriteFollowUps}
          onClose={() => setOpenId(null)}
        />
      )}
      {dialog}
    </>
  );
}
