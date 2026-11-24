"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { CenterDialog } from "@/components/ui/center-dialog";
import { fireToast } from "@/lib/toast";
import { CATEGORY_LABEL, type CategoryCode } from "@/lib/incentives/rules-config/spec";
import { checkIncentiveProgramDeletion, deleteIncentiveProgram } from "@/app/(masters)/master-setup/incentive-rules/actions";
import type { ProgrammeDeletion } from "@/lib/queries/incentive-rules";

/**
 * Admin & Master Setup → Incentive Rules: deleting one programme, with its own draft and rejected versions. The dialog
 * shows, from the server, exactly what would go and anything that stops it; the deletion needs the programme's code
 * typed back, and the server checks everything again (permission, dependencies, the code) before changing anything.
 * The database never erases a programme, a version or its history: the drafts are discarded, the programme is
 * deactivated and leaves the list, and every record and history entry is kept.
 */

const FIELD = "h-9 w-full rounded-lg border border-hairline-strong bg-white px-2.5 text-[13px] text-ink-strong";

export function DeleteProgrammeButton({ programId, code, name }: { programId: string; code: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [deletion, setDeletion] = React.useState<ProgrammeDeletion | null>(null);
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  async function start() {
    setOpen(true);
    setDeletion(null);
    setTyped("");
    setProblem(null);
    setBusy(true);
    try {
      const r = await checkIncentiveProgramDeletion({ programId });
      if (r.ok) setDeletion(r.deletion);
      else setProblem(r.error);
    } catch {
      setProblem("What deleting this programme would do couldn't be checked. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await deleteIncentiveProgram({ programId, confirmCode: typed });
      if (!r.ok) {
        setProblem(r.error);
        fireToast({ message: `${code} wasn't deleted.`, type: "error" });
        return;
      }
      fireToast({ message: `Programme ${code} deleted${r.discarded ? ` with ${r.discarded} draft version${r.discarded === 1 ? "" : "s"}` : ""}.`, type: "success" });
      setOpen(false);
      router.refresh();
    } catch {
      setProblem("The programme couldn't be deleted. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const blocked = !!deletion && deletion.blockers.length > 0;
  const n = deletion?.drafts.length ?? 0;
  return (
    <>
      <button type="button" onClick={() => void start()} aria-label={`Delete programme ${code}`} className="inline-flex h-8 items-center gap-1 rounded-pill border border-[#F5C2C2] bg-white px-3 text-[12.5px] font-bold text-[#B91C1C] hover:bg-[#FEF2F2]">
        <Trash2 size={14} aria-hidden /> Delete programme
      </button>
      <CenterDialog
        open={open}
        title={`Delete programme ${code}`}
        subtitle={name}
        accentBar="linear-gradient(90deg, #B91C1C, #EF4444)"
        width={560}
        onClose={() => !busy && setOpen(false)}
        footer={
          <div className="flex items-center justify-end gap-2">
            {problem && <p role="alert" className="mr-auto text-[12.5px] font-semibold text-[#B91C1C]">{problem}</p>}
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="h-9 rounded-lg border border-hairline-strong bg-white px-4 text-[13.5px] font-semibold">Cancel</button>
            <button type="button" disabled={busy || !deletion || blocked || typed.trim() !== code} onClick={() => void confirm()} className="h-9 rounded-lg px-4 text-[13.5px] font-semibold text-white disabled:opacity-50" style={{ background: "#B91C1C" }}>
              {n ? `Delete ${code} and ${n} draft${n === 1 ? "" : "s"}` : `Delete ${code}`}
            </button>
          </div>
        }
      >
        {!deletion ? (
          <p role="status" className="text-[13px] text-ink-muted">{busy ? "Checking what this programme holds…" : "—"}</p>
        ) : (
          <div className="grid gap-3 text-[13px] text-ink-strong">
            <p>
              You are deleting <strong>{deletion.name}</strong> <span className="font-mono text-[12px] text-ink-subtle">{deletion.code}</span>.
            </p>
            <div>
              <p className="font-semibold">{n ? `Its ${n} draft version${n === 1 ? "" : "s"} will be deleted with it:` : "It has no draft versions."}</p>
              {n > 0 && (
                <ul className="mt-1 list-disc pl-5 text-[12.5px]">
                  {deletion.drafts.map((d) => (
                    <li key={d.id}>
                      Version {d.versionNo} · Category {d.categoryCode} ({CATEGORY_LABEL[d.categoryCode as CategoryCode]}) · {d.status === "rejected" ? "rejected" : "draft"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="rounded-lg border border-hairline bg-[#F7F9FC] px-3 py-2 text-[12.5px] text-ink-muted">
              Only this programme&apos;s own drafts go. Published rules, calculations, approvals, releases and payments are never deleted. The programme is deactivated and leaves the list; the drafts are discarded; every record and its history are kept.
            </p>
            {blocked ? (
              <div role="alert" className="rounded-lg border border-[#F5C2C2] bg-[#FEF2F2] px-3 py-2 text-[12.5px] text-[#991B1B]">
                <p className="font-bold">It can&apos;t be deleted:</p>
                <ul className="mt-1 list-disc pl-5">
                  {deletion.blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <label className="grid gap-1 text-[12px] font-semibold text-ink-muted">
                Type the programme&apos;s code, {deletion.code}, to confirm
                <input aria-label="Programme code to confirm" className={FIELD} value={typed} maxLength={32} autoComplete="off" onChange={(e) => setTyped(code === code.toUpperCase() ? e.target.value.toUpperCase() : e.target.value)} />
              </label>
            )}
          </div>
        )}
      </CenterDialog>
    </>
  );
}
