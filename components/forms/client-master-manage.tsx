"use client";

import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Download, Trash2, UserCheck, UserX } from "lucide-react";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";
import {
  checkCustomersForDelete,
  deleteCustomersPermanently,
  setCustomersActive,
} from "@/app/(forms-module)/forms/client-kyc/customer-manage-actions";
import {
  DELETE_WORD,
  MANAGE_LIMITS,
  customersLabel,
  deletedCustomerSheets,
  namesPreview,
  type CheckedCustomer,
  type CustomerIdentity,
  type DeletedCustomer,
} from "@/lib/masters/customer-manage-shared";

/**
 * Deactivate / Activate and Delete permanently, in the Customer Master's filter
 * band beside CSV, Excel and PDF. Admins only: the table renders these only
 * for them, and every action checks again on the server.
 *
 * Both act on the ticked customers — always shown, disabled until something is
 * ticked. Deactivate keeps every record (an Inactive label, findable with the
 * Status filter). Delete permanently checks each customer for linked records
 * first, deletes only those with none, and offers the rest Deactivate instead.
 */

type Picked = Pick<ClientMasterRow, "id" | "name" | "code" | "isActive">;

const BAND_BUTTON =
  "shrink-0 inline-flex items-center gap-1 rounded-pill px-2 h-8 text-[11.5px] font-semibold bg-surface-card border whitespace-nowrap transition-colors disabled:opacity-45 disabled:cursor-not-allowed";

const NOTHING_TICKED = "Select customers first";

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const OFFLINE = "Couldn't reach the server. Try again in a moment.";
const fmt = (n: number) => n.toLocaleString("en-IN");
const nameOf = (c: { name: string; code: string | null }) => (c.code ? `${c.name} (${c.code})` : c.name || "Unknown customer");

export function ClientMasterManage({
  ticked,
  clear,
  accent,
  onActiveChanged,
  onDeleted,
}: {
  ticked: Picked[];
  clear: () => void;
  accent: string;
  /** These customers are now active (or inactive), as of `updatedAt` — shown at once, without a reload. */
  onActiveChanged: (ids: string[], active: boolean, updatedAt: string) => void;
  /** These customers are gone — taken off the list at once. */
  onDeleted: (ids: string[]) => void;
}) {
  const [open, setOpen] = React.useState<null | "active" | "delete">(null);
  // The selection as it was when the dialog opened: the dialog works on that, whatever happens to the ticks meanwhile.
  const [frozen, setFrozen] = React.useState<Picked[]>([]);
  const n = ticked.length;
  const activating = n > 0 && ticked.every((r) => !r.isActive);
  const count = n > 0 ? ` (${fmt(n)})` : "";
  const openWith = (which: "active" | "delete") => {
    setFrozen(ticked);
    setOpen(which);
  };

  const activeHint = n === 0 ? NOTHING_TICKED : activating ? "Mark the ticked customers active again" : "Mark the ticked customers inactive. No data is removed.";
  const deleteHint = n === 0 ? NOTHING_TICKED : "Check the ticked customers for linked records, then delete those with none";

  return (
    <>
      <span title={activeHint} className="inline-flex">
        <button
          type="button"
          disabled={n === 0}
          title={activeHint}
          onClick={() => openWith("active")}
          className={`${BAND_BUTTON} text-ink-soft border-hairline hover:border-hairline-strong hover:text-ink-strong`}
        >
          {activating ? <UserCheck size={13} strokeWidth={2.3} className="shrink-0" /> : <UserX size={13} strokeWidth={2.3} className="shrink-0" />}
          {activating ? "Activate" : "Deactivate"}
          {count}
        </button>
      </span>
      <span title={deleteHint} className="inline-flex">
        <button
          type="button"
          disabled={n === 0}
          title={deleteHint}
          onClick={() => openWith("delete")}
          className={BAND_BUTTON}
          style={{
            color: "var(--color-red)",
            borderColor: "color-mix(in srgb, var(--color-red) 40%, transparent)",
            background: "color-mix(in srgb, var(--color-red) 6%, var(--color-surface-card))",
          }}
        >
          <Trash2 size={13} strokeWidth={2.3} className="shrink-0" />
          Delete permanently{count}
        </button>
      </span>

      {open === "active" && (
        <ActiveDialog
          picked={frozen}
          accent={accent}
          onClose={() => setOpen(null)}
          onDone={(ids, active, at) => {
            onActiveChanged(ids, active, at);
            clear();
            setOpen(null);
          }}
        />
      )}
      {open === "delete" && (
        <DeleteDialog
          picked={frozen}
          accent={accent}
          onActiveChanged={onActiveChanged}
          onDeleted={(ids) => {
            onDeleted(ids);
            clear();
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/* ── Dialog frame ────────────────────────────────────────────────────────── */

function Modal({
  label,
  busy,
  accent,
  wide,
  onClose,
  children,
}: {
  label: string;
  busy: boolean;
  accent: string;
  wide?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, busy]);
  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center p-4"
      style={{ background: "rgba(15,23,42,0.45)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div
        className={`w-full ${wide ? "max-w-[720px]" : "max-w-[480px]"} max-h-[90vh] overflow-y-auto rounded-section bg-surface-card px-6 py-6`}
        style={{ border: "1px solid var(--color-ink-strong)", boxShadow: `0 3px 0 0 ${accent}, 0 30px 60px -20px rgba(15,23,42,0.4)` }}
      >
        {children}
      </div>
    </div>
  );
}

function Heading({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden
        className="shrink-0 grid place-items-center rounded-full"
        style={{ width: 36, height: 36, background: `color-mix(in srgb, ${tone} 12%, transparent)`, color: tone }}
      >
        <AlertTriangle size={18} strokeWidth={2.4} />
      </span>
      <h2 className="font-bold text-ink-strong pt-1.5" style={{ fontFamily: "var(--font-display), system-ui, sans-serif", fontSize: 18 }}>
        {children}
      </h2>
    </div>
  );
}

const CANCEL = "rounded-chip px-4 h-10 text-[14px] font-semibold text-ink-soft border border-hairline disabled:opacity-40";
const PRIMARY = "rounded-chip px-5 h-10 text-[14px] font-bold text-white disabled:opacity-50";

/* ── Deactivate / Activate ───────────────────────────────────────────────── */

/** Mark the ticked customers active or inactive, in parts the server takes. Stops at the first refusal and says how far it got. */
async function runSetActive(ids: string[], active: boolean): Promise<{ changed: string[]; updatedAt: string; error: string | null }> {
  const changed: string[] = [];
  let updatedAt = new Date().toISOString();
  for (const part of chunks(ids, MANAGE_LIMITS.setActive)) {
    try {
      const res = await setCustomersActive({ ids: part, active });
      if (!res.ok) return { changed, updatedAt, error: res.error };
      changed.push(...res.changed.map((c) => c.id));
      updatedAt = res.updatedAt;
    } catch {
      return { changed, updatedAt, error: OFFLINE };
    }
  }
  return { changed, updatedAt, error: null };
}

function ActiveDialog({
  picked,
  accent,
  onClose,
  onDone,
}: {
  picked: Picked[];
  accent: string;
  onClose: () => void;
  onDone: (ids: string[], active: boolean, updatedAt: string) => void;
}) {
  const activating = picked.every((r) => !r.isActive);
  const target = picked.filter((r) => r.isActive !== activating);
  const already = picked.length - target.length;
  const verb = activating ? "Activate" : "Deactivate";
  const [busy, setBusy] = React.useState(false);

  async function run() {
    setBusy(true);
    const res = await runSetActive(target.map((r) => r.id), activating);
    setBusy(false);
    const done = `${customersLabel(res.changed.length)} ${activating ? "activated" : "deactivated"}.`;
    const left = already > 0 ? ` ${fmt(already)} ${already === 1 ? "was" : "were"} already ${activating ? "active" : "inactive"} and left as they were.` : "";
    if (res.error) {
      toast.error(res.changed.length > 0 ? `${done} Then stopped: ${res.error}` : res.error);
      if (res.changed.length > 0) onDone(res.changed, activating, res.updatedAt);
      return;
    }
    toast.success(done + left);
    onDone(res.changed, activating, res.updatedAt);
  }

  return (
    <Modal label={`${verb} customers`} busy={busy} accent={accent} onClose={onClose}>
      <Heading tone={accent}>
        {verb} {customersLabel(target.length)}?
      </Heading>
      <p className="mt-3 font-semibold text-ink-soft" style={{ fontSize: 13 }}>
        {namesPreview(target.map(nameOf))}
      </p>
      {already > 0 && (
        <p className="mt-2 text-ink-muted" style={{ fontSize: 13 }}>
          {fmt(already)} of the {fmt(picked.length)} ticked {already === 1 ? "is" : "are"} already {activating ? "active" : "inactive"} and will not be changed. Only{" "}
          {activating ? "the inactive" : "the active"} {target.length === 1 ? "one" : fmt(target.length)} will be.
        </p>
      )}
      <p className="mt-2 text-ink-muted" style={{ fontSize: 13 }}>
        {activating
          ? "They show as Active again. Nothing else on them changes."
          : "No data is removed. They stay in the list with an Inactive label, and can be found with Status → Inactive. They can still be picked when creating sales orders."}
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={CANCEL}>
          Cancel
        </button>
        <button type="button" onClick={() => void run()} disabled={busy || target.length === 0} className={PRIMARY} style={{ background: accent }}>
          {busy ? "Working…" : `${verb} ${customersLabel(target.length)}`}
        </button>
      </div>
    </Modal>
  );
}

/* ── Delete permanently ──────────────────────────────────────────────────── */

type Phase =
  | { at: "checking"; done: number }
  | { at: "check-failed"; error: string }
  | { at: "review"; deletable: CheckedCustomer[]; blocked: CheckedCustomer[]; missing: number }
  | { at: "deleting"; done: number; total: number }
  | {
      at: "finished";
      deleted: DeletedCustomer[];
      skipped: (CustomerIdentity & { reasons: string[] })[];
      failed: (CustomerIdentity & { error: string })[];
      deletedBy: string;
      deletedAt: string;
    };

/** The deleted customers' details as an .xlsx, built here in the browser. */
async function downloadDeleted(deleted: DeletedCustomer[], meta: { deletedAt: string; deletedBy: string }) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const sheet of deletedCustomerSheets(deleted, meta)) {
    const ws = sheet.rows.length > 0 ? XLSX.utils.json_to_sheet(sheet.rows) : XLSX.utils.aoa_to_sheet([["None"]]);
    XLSX.utils.book_append_sheet(wb, ws, sheet.name);
  }
  XLSX.writeFile(wb, `deleted-customers-${meta.deletedAt.slice(0, 16).replace(/[-:T]/g, "")}.xlsx`);
}

const LIST_SHOWN = 200;

function CustomerList({ rows, reasons }: { rows: (CustomerIdentity & { reasons?: string[]; error?: string })[]; reasons?: boolean }) {
  const shown = rows.slice(0, LIST_SHOWN);
  return (
    <ul className="mt-2 max-h-[220px] overflow-y-auto rounded-lg border border-hairline divide-y divide-hairline" style={{ fontSize: 12.5 }}>
      {shown.map((r) => (
        <li key={r.id} className="px-3 py-1.5">
          <span className="font-semibold text-ink-strong">{nameOf(r)}</span>
          {reasons && (r.reasons?.length || r.error) ? (
            <span className="block text-ink-muted">{r.error ?? r.reasons?.join(" · ")}</span>
          ) : null}
        </li>
      ))}
      {rows.length > shown.length && <li className="px-3 py-1.5 text-ink-muted">and {fmt(rows.length - shown.length)} more</li>}
    </ul>
  );
}

function DeleteDialog({
  picked,
  accent,
  onActiveChanged,
  onDeleted,
  onClose,
}: {
  picked: Picked[];
  accent: string;
  onActiveChanged: (ids: string[], active: boolean, updatedAt: string) => void;
  onDeleted: (ids: string[]) => void;
  onClose: () => void;
}) {
  const red = "var(--color-red)";
  const [phase, setPhase] = React.useState<Phase>({ at: "checking", done: 0 });
  const [typed, setTyped] = React.useState("");
  const [instead, setInstead] = React.useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  // Checking changes nothing, so it can be cancelled; deleting cannot be interrupted halfway.
  const busy = phase.at === "deleting" || instead.busy;

  // The check, once, when the dialog opens: every ticked customer, on the server.
  React.useEffect(() => {
    let live = true;
    void (async () => {
      const deletable: CheckedCustomer[] = [];
      const blocked: CheckedCustomer[] = [];
      let missing = 0;
      for (const part of chunks(picked.map((r) => r.id), MANAGE_LIMITS.check)) {
        let res;
        try {
          res = await checkCustomersForDelete({ ids: part });
        } catch {
          if (live) setPhase({ at: "check-failed", error: OFFLINE });
          return;
        }
        if (!live) return;
        if (!res.ok) {
          setPhase({ at: "check-failed", error: res.error });
          return;
        }
        deletable.push(...res.deletable);
        blocked.push(...res.blocked);
        missing += res.missing.length;
        setPhase({ at: "checking", done: deletable.length + blocked.length + missing });
      }
      if (live) setPhase({ at: "review", deletable, blocked, missing });
    })();
    return () => {
      live = false;
    };
  }, [picked]);

  async function deactivateInstead(rows: CheckedCustomer[]) {
    const active = rows.filter((r) => r.isActive);
    if (active.length === 0) return;
    setInstead({ busy: true, note: null });
    const res = await runSetActive(active.map((r) => r.id), false);
    if (res.changed.length > 0) onActiveChanged(res.changed, false, res.updatedAt);
    const done = `${customersLabel(res.changed.length)} deactivated instead.`;
    setInstead({ busy: false, note: res.error ? `${done} Then stopped: ${res.error}` : done });
    if (phase.at === "review") {
      const changed = new Set(res.changed);
      setPhase({ ...phase, blocked: phase.blocked.map((b) => (changed.has(b.id) ? { ...b, isActive: false } : b)) });
    }
  }

  async function runDelete(review: Extract<Phase, { at: "review" }>) {
    const ids = review.deletable.map((r) => r.id);
    const deleted: DeletedCustomer[] = [];
    const skipped: (CustomerIdentity & { reasons: string[] })[] = review.blocked.map((b) => ({ id: b.id, name: b.name, code: b.code, gstin: b.gstin, reasons: b.reasons }));
    const failed: (CustomerIdentity & { error: string })[] = [];
    let deletedBy = "";
    let deletedAt = new Date().toISOString();
    const byId = new Map(review.deletable.map((r) => [r.id, r]));
    const parts = chunks(ids, MANAGE_LIMITS.delete);
    setPhase({ at: "deleting", done: 0, total: ids.length });
    let done = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      let res;
      try {
        res = await deleteCustomersPermanently({ ids: part, confirm: typed });
      } catch {
        res = { ok: false as const, error: OFFLINE };
      }
      if (!res.ok) {
        // This part and every one after it were not deleted.
        for (const id of parts.slice(i).flat()) {
          const c = byId.get(id)!;
          failed.push({ id, name: c.name, code: c.code, gstin: c.gstin, error: res.error });
        }
        break;
      }
      deleted.push(...res.deleted);
      skipped.push(...res.skipped.map((s) => (s.name ? s : { ...s, name: byId.get(s.id)?.name ?? "", code: byId.get(s.id)?.code ?? null })));
      failed.push(...res.failed);
      deletedBy = res.deletedBy;
      deletedAt = res.deletedAt;
      done += part.length;
      setPhase({ at: "deleting", done, total: ids.length });
      const gone = res.deleted.map((d) => String(d.customer.id));
      if (gone.length > 0) onDeleted(gone);
    }
    setPhase({ at: "finished", deleted, skipped, failed, deletedBy, deletedAt });
  }

  return (
    <Modal label="Delete customers permanently" busy={busy} accent={red} wide onClose={onClose}>
      {phase.at === "checking" && (
        <>
          <Heading tone={red}>Checking {customersLabel(picked.length)} for linked records…</Heading>
          <p className="mt-3 text-ink-muted" style={{ fontSize: 13 }} role="status">
            {fmt(phase.done)} of {fmt(picked.length)} checked. Nothing is deleted yet.
          </p>
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={onClose} className={CANCEL}>
              Cancel
            </button>
          </div>
        </>
      )}

      {phase.at === "check-failed" && (
        <>
          <Heading tone={red}>Could not check the customers</Heading>
          <p className="mt-3 text-ink-muted" style={{ fontSize: 13 }} role="alert">
            {phase.error} Nothing was deleted.
          </p>
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={onClose} className={CANCEL}>
              Close
            </button>
          </div>
        </>
      )}

      {phase.at === "review" && (
        <>
          <Heading tone={red}>Delete permanently</Heading>
          <p className="mt-2 text-ink-muted" style={{ fontSize: 13 }}>
            {fmt(picked.length)} ticked: {fmt(phase.deletable.length)} can be deleted, {fmt(phase.blocked.length)} cannot.
            {phase.missing > 0 && ` ${fmt(phase.missing)} ${phase.missing === 1 ? "is" : "are"} no longer in the Customer Master.`}
          </p>

          <section className="mt-4" aria-label="Can be deleted">
            <h3 className="font-bold text-ink-strong" style={{ fontSize: 14 }}>
              Can be deleted ({fmt(phase.deletable.length)})
            </h3>
            {phase.deletable.length === 0 ? (
              <p className="mt-1 text-ink-muted" style={{ fontSize: 13 }}>
                None. Every ticked customer has linked records.
              </p>
            ) : (
              <>
                <CustomerList rows={phase.deletable} />
                <p className="mt-2 font-semibold" style={{ fontSize: 13, color: red }}>
                  Their contacts, addresses, bank accounts, products, sales lines and credit-limit history will also be deleted. This cannot be undone.
                </p>
                <label className="mt-3 block text-ink-soft" style={{ fontSize: 13 }}>
                  Type <b>{DELETE_WORD}</b> to confirm
                  <input
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={`Type ${DELETE_WORD} to confirm`}
                    className="mt-1 block w-full rounded-lg h-10 px-3 bg-surface-card border outline-none text-[13.5px] text-ink-strong"
                    style={{ borderColor: "var(--color-hairline-strong)" }}
                  />
                </label>
              </>
            )}
          </section>

          <section className="mt-5" aria-label="Cannot be deleted">
            <h3 className="font-bold text-ink-strong" style={{ fontSize: 14 }}>
              Cannot be deleted ({fmt(phase.blocked.length)})
            </h3>
            {phase.blocked.length === 0 ? (
              <p className="mt-1 text-ink-muted" style={{ fontSize: 13 }}>
                None.
              </p>
            ) : (
              <>
                <p className="mt-1 text-ink-muted" style={{ fontSize: 12.5 }}>
                  These have linked records. They are never deleted, and their links are never cleared. A &ldquo;Same name found in …&rdquo; reason is a name match, not a direct link.
                </p>
                <CustomerList rows={phase.blocked} reasons />
                <div className="mt-2 flex items-center gap-3 flex-wrap">
                  {phase.blocked.some((b) => b.isActive) ? (
                    <button
                      type="button"
                      disabled={instead.busy}
                      onClick={() => void deactivateInstead(phase.blocked)}
                      className="rounded-chip px-4 h-9 text-[13px] font-semibold text-ink-soft border border-hairline disabled:opacity-50"
                    >
                      {instead.busy ? "Working…" : `Deactivate instead (${fmt(phase.blocked.filter((b) => b.isActive).length)})`}
                    </button>
                  ) : (
                    <span className="text-ink-muted" style={{ fontSize: 12.5 }}>
                      All of these are inactive.
                    </span>
                  )}
                  {instead.note && (
                    <span className="text-ink-soft" style={{ fontSize: 12.5 }} role="status">
                      {instead.note}
                    </span>
                  )}
                </div>
              </>
            )}
          </section>

          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={CANCEL}>
              Cancel
            </button>
            {phase.deletable.length > 0 && (
              <button
                type="button"
                disabled={busy || typed.trim() !== DELETE_WORD}
                onClick={() => void runDelete(phase)}
                className={PRIMARY}
                style={{ background: red }}
              >
                Delete {customersLabel(phase.deletable.length)}
              </button>
            )}
          </div>
        </>
      )}

      {phase.at === "deleting" && (
        <>
          <Heading tone={red}>Deleting…</Heading>
          <p className="mt-3 text-ink-muted" style={{ fontSize: 13 }} role="status">
            {fmt(phase.done)} of {fmt(phase.total)} done. Each customer is checked again before it is deleted.
          </p>
        </>
      )}

      {phase.at === "finished" && (
        <>
          <Heading tone={red}>Finished</Heading>
          <p className="mt-3 font-semibold text-ink-strong" style={{ fontSize: 14 }} role="status">
            Deleted {fmt(phase.deleted.length)} · Skipped {fmt(phase.skipped.length)} · Failed {fmt(phase.failed.length)}
          </p>
          {phase.skipped.length > 0 && (
            <section className="mt-3" aria-label="Skipped">
              <h3 className="font-bold text-ink-strong" style={{ fontSize: 13.5 }}>
                Skipped, with the reason
              </h3>
              <CustomerList rows={phase.skipped} reasons />
            </section>
          )}
          {phase.failed.length > 0 && (
            <section className="mt-3" aria-label="Failed">
              <h3 className="font-bold text-ink-strong" style={{ fontSize: 13.5 }}>
                Failed, nothing of these was deleted
              </h3>
              <CustomerList rows={phase.failed} reasons />
            </section>
          )}
          <div className="mt-6 flex justify-end gap-2 flex-wrap">
            {phase.deleted.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  void downloadDeleted(phase.deleted, { deletedAt: phase.deletedAt, deletedBy: phase.deletedBy }).catch(() =>
                    toast.error("Could not build the Excel file."),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-chip px-4 h-10 text-[14px] font-semibold text-ink-soft border border-hairline"
              >
                <Download size={15} strokeWidth={2.3} />
                Download deleted customers (Excel)
              </button>
            )}
            <button type="button" onClick={onClose} className={PRIMARY} style={{ background: accent }}>
              Close
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
