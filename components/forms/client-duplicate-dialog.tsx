"use client";

import * as React from "react";
import { toast } from "sonner";
import { Pencil, Undo2, UserCheck } from "lucide-react";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";
import type { DuplicateFlags, DuplicateGroup, DuplicateReview } from "@/lib/masters/customer-duplicates";
import { markNotDuplicate, undoNotDuplicate } from "@/app/(forms-module)/forms/client-kyc/actions";
import { CenterDialog } from "@/components/ui/center-dialog";
import { formatInr } from "@/lib/format";
import { fmtDate } from "@/lib/dates";
import { KYC_ACCENT } from "./kyc/fields";

const KIND_LABEL = { gstin: "Duplicate GSTIN", name: "Possible duplicate" } as const;

const BADGE =
  "inline-flex items-center rounded-pill px-2 h-[20px] text-[11px] font-bold whitespace-nowrap border transition-opacity hover:opacity-80";

const TONE = {
  gstin: { background: "var(--color-red-bg)", color: "var(--color-red-deep)", borderColor: "color-mix(in srgb, var(--color-red) 35%, transparent)" },
  name: { background: "var(--color-amber-bg)", color: "var(--color-amber-deep)", borderColor: "color-mix(in srgb, var(--color-amber) 45%, transparent)" },
  dismissed: { background: "var(--color-slate-bg)", color: "var(--color-slate-deep)", borderColor: "var(--color-hairline)" },
} as const;

/**
 * The badges beside a company's name: red Duplicate GSTIN, amber Possible
 * duplicate, or a grey Not a duplicate where someone has said so. Each opens
 * the side-by-side comparison.
 */
export function DuplicateBadges({
  flags,
  onOpen,
}: {
  flags: DuplicateFlags | undefined;
  onOpen: (group: DuplicateGroup) => void;
}) {
  if (!flags) return null;
  const groups = [flags.gstin, flags.name].filter((g): g is DuplicateGroup => Boolean(g));
  if (groups.length === 0) return null;
  return (
    <>
      {groups.map((g) => (
        <button
          key={g.kind}
          type="button"
          className={BADGE}
          style={g.review ? TONE.dismissed : TONE[g.kind]}
          title={
            g.review
              ? `Marked not a duplicate${g.review.markedByName ? ` by ${g.review.markedByName}` : ""} — click to compare or undo`
              : `${g.memberIds.length} customers ${g.kind === "gstin" ? "share this GSTIN" : "have a matching name"} — click to compare`
          }
          onClick={(e) => {
            e.stopPropagation();
            onOpen(g);
          }}
        >
          {g.review ? "Not a duplicate" : KIND_LABEL[g.kind]}
        </button>
      ))}
    </>
  );
}

type Field = { label: string; value: (r: ClientMasterRow) => string | null; match?: DuplicateGroup["kind"] };

const FIELDS: Field[] = [
  { label: "Company", value: (r) => r.name, match: "name" },
  { label: "Client Code", value: (r) => r.code },
  { label: "GSTIN", value: (r) => r.gstin, match: "gstin" },
  { label: "GST Registration Type", value: (r) => r.gstRegistrationType },
  { label: "PAN", value: (r) => r.panNo },
  { label: "State", value: (r) => r.state },
  { label: "Sales Co-ordinator", value: (r) => r.salesRepName },
  { label: "Customer Type", value: (r) => r.customerTypes.join(", ") || null },
  { label: "Credit Days", value: (r) => (r.creditDays === null ? null : String(r.creditDays)) },
  { label: "Credit Limit", value: (r) => (r.creditLimit === null ? null : formatInr(Number(r.creditLimit))) },
  { label: "Status", value: (r) => (r.dormantAt ? "Dormant" : r.isActive ? "Active" : "Inactive") },
  { label: "Created", value: (r) => fmtDate(r.createdAt) },
];

/**
 * The customers of one duplicate group, side by side, each with an Edit
 * button — and "Not a duplicate" (or its undo). Nothing is merged or deleted
 * from here: correcting a GSTIN or a name is an ordinary edit, and the badge
 * goes once the customers no longer match.
 */
export function DuplicateDialog({
  group,
  rows,
  extraFields = [],
  onEdit,
  onMarked,
  onUndone,
  onClose,
}: {
  group: DuplicateGroup;
  /** The group's customers, in the group's order. */
  rows: ClientMasterRow[];
  /** More rows of fields to compare, after the customer's own. */
  extraFields?: Field[];
  onEdit: (row: ClientMasterRow) => void;
  onMarked: (review: DuplicateReview) => void;
  onUndone: (reviewId: string) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const fields = [...FIELDS, ...extraFields];

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch {
      toast.error("Couldn't reach the server. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const mark = () =>
    run(async () => {
      const res = await markNotDuplicate({ kind: group.kind, memberIds: rows.map((r) => r.id) });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onMarked(res.review);
      toast.success(`Marked not a duplicate. Another customer joining this group flags it again.`, {
        action: { label: "Undo", onClick: () => void undo(res.review.id) },
      });
    });

  const undo = (reviewId: string) =>
    run(async () => {
      const res = await undoNotDuplicate(reviewId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onUndone(reviewId);
      toast.success("Flagged again.");
    });

  const subtitle =
    group.kind === "gstin"
      ? `${rows.length} customers share the GSTIN ${group.key}.`
      : `${rows.length} customers have names that match once case, spaces, punctuation, bracketed text, a leading or trailing "XXX" and Pvt / Ltd are ignored.`;

  return (
    <CenterDialog
      open
      title={KIND_LABEL[group.kind]}
      subtitle={subtitle}
      onClose={onClose}
      width={Math.min(1240, 260 + rows.length * 250)}
      accentBar={group.kind === "gstin" ? "var(--color-red)" : "var(--color-amber)"}
      footer={
        <>
          {group.review ? (
            <>
              <span className="mr-auto text-ink-muted" style={{ fontSize: 12.5 }}>
                Marked not a duplicate
                {group.review.markedByName ? ` by ${group.review.markedByName}` : ""} on {fmtDate(group.review.markedAt)}.
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void undo(group.review!.id)}
                className="inline-flex items-center gap-1.5 rounded-chip px-3.5 h-10 text-[14px] font-semibold text-ink-soft bg-surface-card border border-hairline disabled:opacity-50"
              >
                <Undo2 size={15} strokeWidth={2.3} />
                Undo — flag again
              </button>
            </>
          ) : (
            <>
              <span className="mr-auto text-ink-muted" style={{ fontSize: 12.5 }}>
                Nothing is merged or deleted here. Correct a record with Edit, or mark them as different customers.
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void mark()}
                className="inline-flex items-center gap-1.5 rounded-chip px-3.5 h-10 text-[14px] font-semibold text-white disabled:opacity-50"
                style={{ background: KYC_ACCENT }}
              >
                <UserCheck size={15} strokeWidth={2.3} />
                Not a duplicate
              </button>
            </>
          )}
        </>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              <th className="text-left align-bottom pb-2 pr-3 text-ink-muted font-semibold" style={{ width: 170 }}>
                Field
              </th>
              {rows.map((r) => (
                <th key={r.id} className="text-left align-bottom pb-2 px-3" style={{ minWidth: 210 }}>
                  <button
                    type="button"
                    onClick={() => onEdit(r)}
                    className="inline-flex items-center gap-1.5 rounded-pill px-3 h-8 text-[13px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap hover:border-hairline-strong hover:text-ink-strong"
                  >
                    <Pencil size={13} strokeWidth={2.3} />
                    Edit
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map((f) => {
              const values = rows.map((r) => f.value(r)?.trim() || null);
              const differs = new Set(values.map((v) => (v ?? "").toLowerCase())).size > 1;
              return (
                <tr key={f.label} style={{ borderTop: "1px solid var(--color-hairline)" }}>
                  <td className="py-2 pr-3 text-ink-muted font-semibold align-top">{f.label}</td>
                  {values.map((v, i) => (
                    <td
                      key={rows[i]!.id}
                      className="py-2 px-3 align-top text-ink-strong"
                      style={{
                        background:
                          f.match === group.kind
                            ? group.kind === "gstin"
                              ? "var(--color-red-bg)"
                              : "var(--color-amber-bg)"
                            : undefined,
                        fontWeight: f.match === group.kind ? 700 : differs ? 600 : 400,
                      }}
                    >
                      {v ?? <span className="text-ink-muted">—</span>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </CenterDialog>
  );
}

export type { Field as DuplicateCompareField };
