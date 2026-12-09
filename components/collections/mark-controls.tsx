"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Flag, MoreHorizontal, Undo2 } from "lucide-react";
import { CenterDialog } from "@/components/ui/center-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { fireToast } from "@/lib/toast";
import { fmtDateTime } from "@/lib/dates";
import { completeCollection, setCompanyMarks } from "@/app/(collection-module)/collection/marks-actions";
import { MARKS_NOT_READY, STATE_LABELS, markStateOf, marksMessage, type CompanyMarks, type MarkKind, type MarkState } from "@/lib/collections/marks";
import type { CompletionOrigin } from "@/lib/collections/balances/closures";

/**
 * MARK AS PRIORITY / COLLECTION DONE in the Tracker: the shared runner (one
 * request at a time, confirmation before COLLECTION DONE, toast, refresh), the
 * row's ⋯ menu, the badge beside the company name and the row's colouring.
 * The bulk bar (tracker-bulk-bar.tsx) and the Commitments page's Payment Done
 * use the same runner, so every way in behaves identically. Collection Done
 * moves the company to Collection Logs (completeCollection); priority, and
 * undoing an older done mark, go through setCompanyMarks. Permissions are
 * decided on the server and passed down as flags; the actions check them again.
 */

export interface MarkTarget {
  id: string;
  name: string;
}

/** `origin` = where Collection Done is used: the Tracker ("Collection Done") or the Commitments page ("Payment Done"). */
export function useMarkRunner({ onDone, origin = "tracker" }: { onDone?: () => void; origin?: CompletionOrigin } = {}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const pendingRef = React.useRef(false); // blocks a second request before React re-renders the disabled controls
  const [confirm, setConfirm] = React.useState<MarkTarget[] | null>(null);

  const execute = React.useCallback(
    async (targets: MarkTarget[], kind: MarkKind, active: boolean) => {
      if (pendingRef.current || targets.length === 0) return;
      pendingRef.current = true;
      setPending(true);
      try {
        const companyIds = targets.map((t) => t.id);
        // Collection Done / Payment Done moves the companies to Collection Logs; everything else is a mark.
        const res = kind === "done" && active ? await completeCollection({ companyIds, origin }) : await setCompanyMarks({ companyIds, kind, active });
        if (!res.ok) fireToast({ message: res.error, type: "error" });
        else {
          fireToast({ message: marksMessage(kind, active, res.updated, res.skipped), type: res.updated > 0 ? "success" : "info" });
          onDone?.();
          router.refresh();
        }
      } catch {
        fireToast({ message: "The change could not be saved. Please try again.", type: "error" });
      } finally {
        pendingRef.current = false;
        setPending(false);
      }
    },
    [onDone, router, origin],
  );

  /** COLLECTION DONE asks first; everything else runs at once. */
  const run = React.useCallback(
    (targets: MarkTarget[], kind: MarkKind, active: boolean) => {
      if (kind === "done" && active) setConfirm(targets);
      else void execute(targets, kind, active);
    },
    [execute],
  );

  const dialog = confirm ? (
    <ConfirmDoneDialog
      targets={confirm}
      origin={origin}
      busy={pending}
      onCancel={() => setConfirm(null)}
      onConfirm={() => {
        const targets = confirm;
        setConfirm(null);
        void execute(targets, "done", true);
      }}
    />
  ) : null;

  return { run, pending, dialog };
}

const LISTED = 8;

function ConfirmDoneDialog({
  targets,
  origin,
  busy,
  onCancel,
  onConfirm,
}: {
  targets: MarkTarget[];
  origin: CompletionOrigin;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const n = targets.length;
  const one = n === 1;
  return (
    <CenterDialog
      open
      title={origin === "commitments" ? "Mark payment done?" : "Mark collection done?"}
      subtitle={n === 1 ? targets[0]!.name : `${n.toLocaleString("en-IN")} companies`}
      onClose={() => !busy && onCancel()}
      accentBar="linear-gradient(90deg, #475569 0%, #1E293B 100%)"
      width={520}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onCancel} className="h-9 rounded-lg border border-hairline-strong bg-white px-3.5 text-[13.5px] font-semibold text-ink-soft hover:bg-[#F8FAFD] disabled:opacity-50">
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="h-9 rounded-lg px-4 text-[13.5px] font-semibold text-white disabled:opacity-50" style={{ background: "#1E293B" }}>
            {busy ? "Saving…" : one ? "Yes, move to Collection Logs" : `Yes, move ${n.toLocaleString("en-IN")} to Collection Logs`}
          </button>
        </>
      }
    >
      <p className="text-[13.5px] text-ink-soft">
        {one ? "This company moves" : "These companies move"} to Collection Logs and {one ? "leaves" : "leave"} the Collection Tracker
        {origin === "commitments" ? `; ${one ? "its commitment is" : "their commitments are"} no longer pending` : ""}. Nothing is deleted: comments, commitments,
        confirmations, escalations and balances stay with {one ? "it" : "them"}. {one ? "It returns" : "They return"} to the Tracker automatically when a newly
        confirmed Bulk Upload gives {one ? "it" : "them"} a non-zero Debit or Credit. Who did it and when is recorded.
      </p>
      {n > 1 && (
        <ul className="mt-3 grid gap-0.5 text-[13px] text-ink-strong" aria-label="Companies to mark">
          {targets.slice(0, LISTED).map((t) => (
            <li key={t.id} className="truncate">
              {t.name}
            </li>
          ))}
          {n > LISTED && <li className="text-ink-subtle">and {(n - LISTED).toLocaleString("en-IN")} more</li>}
        </ul>
      )}
    </CenterDialog>
  );
}

/**
 * The row's ⋯ menu. Only the entries the viewer may use are offered (decided on
 * the server): Mark as priority / Remove priority with collection.priority.set,
 * Mark as Collection Done (moves the company to Collection Logs) with
 * collection.done.set. A company still carrying an older done mark (faded) also
 * offers Undo Collection Done, and removing a lingering priority mark — marking
 * it priority while done would change nothing visible.
 */
export function MarkMenu({
  target,
  marks,
  canSetPriority,
  canSetDone,
  storageReady,
  pending,
  onRun,
}: {
  target: MarkTarget;
  marks: CompanyMarks | null | undefined;
  canSetPriority: boolean;
  canSetDone: boolean;
  storageReady: boolean;
  pending: boolean;
  onRun: (targets: MarkTarget[], kind: MarkKind, active: boolean) => void;
}) {
  const state = markStateOf(marks);
  const items: { label: string; icon: React.ReactNode; kind: MarkKind; active: boolean }[] = [];
  if (canSetPriority) {
    if (marks?.priority) items.push({ label: "Remove priority", icon: <Undo2 size={15} />, kind: "priority", active: false });
    else if (state !== "done") items.push({ label: "Mark as priority", icon: <Flag size={15} />, kind: "priority", active: true });
  }
  if (canSetDone) {
    items.push({ label: "Mark as Collection Done", icon: <CheckCircle2 size={15} />, kind: "done", active: true });
    if (state === "done") items.push({ label: "Undo Collection Done", icon: <Undo2 size={15} />, kind: "done", active: false });
  }
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending || !storageReady}
          aria-label={`Actions for ${target.name}`}
          title={storageReady ? "Priority / Collection done" : MARKS_NOT_READY}
          className="inline-flex size-8 items-center justify-center rounded-lg border border-hairline-strong bg-white text-ink-soft hover:border-[#9fb2d1] hover:text-ink-strong disabled:opacity-50"
        >
          <MoreHorizontal size={15} strokeWidth={2.4} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[12rem]">
        <DropdownMenuLabel>{target.name}</DropdownMenuLabel>
        {items.map((it) => (
          <DropdownMenuItem key={it.label} className="text-[13.5px]" onSelect={() => onRun([target], it.kind, it.active)}>
            {it.icon}
            {it.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The pill beside the company name saying which group the row is in; nothing for pending. */
export function MarkBadge({ marks }: { marks: CompanyMarks | null | undefined }) {
  const state = markStateOf(marks);
  if (state === "pending") return null;
  const info = state === "done" ? marks!.done! : marks!.priority!;
  const title = `${STATE_LABELS[state]}${info.setByName ? ` · ${info.setByName}` : ""}, ${fmtDateTime(info.setAt)}`;
  return (
    <span
      data-mark={state}
      title={title}
      className="ml-2 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 align-middle text-[11px] font-bold"
      style={state === "done" ? { background: "#E2E8F0", color: "#334155" } : { background: "#FDE68A", color: "#713F12" }}
    >
      {state === "done" ? <CheckCircle2 size={11} aria-hidden /> : <Flag size={11} aria-hidden />}
      {STATE_LABELS[state]}
    </span>
  );
}

/**
 * The row's colouring by group. Priority: a full yellow row with a yellow
 * edge, dark text kept as it is (readable). Done: the whole row faded and
 * desaturated but still legible and clickable — undo lives in its menu. These
 * take precedence over the overdue tint, whose badge stays beside the name.
 */
export function markRowStyle(state: MarkState): React.CSSProperties | undefined {
  if (state === "priority") return { background: "#FEF9C3", boxShadow: "inset 3px 0 0 #CA8A04" };
  if (state === "done") return { background: "#F8FAFC", opacity: 0.6, filter: "grayscale(0.5)" };
  return undefined;
}
