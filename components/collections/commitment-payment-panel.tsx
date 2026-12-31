"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { fmtDateTime } from "@/lib/dates";
import { fireToast } from "@/lib/toast";
import { formatInrExact, parseAmount, toPaise } from "@/lib/collections/money";
import { recordPartialPayment } from "@/app/(collection-module)/collection/commitments/actions";

export interface PaymentView {
  id: string;
  amount: string;
  recordedAt: Date;
  recordedByName: string | null;
  collectionPerson: string | null;
}

const newToken = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));

/**
 * One commitment's payments, inline under the company: what has been received and what remains, the entries, and —
 * for someone who may record them — Payment Done and Partial Payment Received. The server checks everything again.
 */
export function CommitmentPaymentPanel({
  companyId,
  companyName,
  commitmentId,
  committed,
  payments,
  canRecord,
  onPaymentDone,
  pending,
}: {
  companyId: string;
  companyName: string;
  /** null = payments can't be recorded here (payment storage not set up). */
  commitmentId: string | null;
  committed: string;
  payments: PaymentView[];
  canRecord: boolean;
  onPaymentDone: () => void;
  /** Payment Done is running. */
  pending: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState("");
  const [token, setToken] = React.useState(newToken);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false); // blocks a second request before React disables the button
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);

  const received = payments.reduce((s, p) => s + toPaise(p.amount), 0n);
  const remaining = toPaise(committed) - received;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busyRef.current || !commitmentId) return;
    const text = value.trim();
    const p = parseAmount(text);
    if (!p.ok) {
      // parseAmount's wording is about committed amounts; this box is about money received.
      setError(/^0+(\.0{1,2})?$/.test(text) || text.startsWith("-") ? "The amount received must be more than zero." : text === "" ? "Enter the amount received." : p.error);
      return;
    }
    if (p.paise > remaining) {
      setError(`The amount received can't be more than the remaining ${formatInrExact(remaining)}.`);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const res = await recordPartialPayment({ companyId, commitmentId, amount: p.text, expectedReceived: `${received / 100n}.${String(received % 100n).padStart(2, "0")}`, token });
      if (!res.ok) {
        setError(res.error);
        router.refresh(); // the balance may have changed under us
      } else {
        setValue("");
        setOpen(false);
        setToken(newToken());
        // A fully paid company leaves the list with this refresh, so that message is a toast, which outlives the row.
        if (res.completed) fireToast({ message: `${companyName} is fully paid and moved to Collection Logs.`, type: "success" });
        else setSaved(`Saved. Remaining ${formatInrExact(res.remaining)}.`);
        router.refresh();
      }
    } catch {
      // The same token is kept, so trying again can't record it twice.
      setError("The payment could not be saved. Please try again.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="mt-1.5 max-w-[300px] font-normal" data-payment-panel>
      {payments.length > 0 && (
        <div className="rounded-md border px-2 py-1.5 text-[12px]" style={{ borderColor: "#FCD9A0", background: "#FFFBEB" }}>
          <p className="flex justify-between gap-3 text-ink-soft">
            Committed Amount: <span className="tabular-nums">{formatInrExact(committed)}</span>
          </p>
          <p className="flex justify-between gap-3 text-ink-soft">
            Total Received: <span className="tabular-nums">{formatInrExact(received)}</span>
          </p>
          <p className="flex justify-between gap-3 text-[13px] font-bold text-[#92400E]">
            Remaining Amount: <span className="tabular-nums">{formatInrExact(remaining)}</span>
          </p>
          <details className="mt-1">
            <summary className="cursor-pointer font-semibold text-ink-strong">Payment history ({payments.length})</summary>
            <ol className="mt-0.5 grid max-h-[110px] gap-1 overflow-y-auto" aria-label={`Payments received from ${companyName}`}>
              {payments.map((p) => (
                <li key={p.id} className="border-t border-[#FCD9A0] pt-0.5 text-ink-soft">
                  <span className="font-semibold tabular-nums text-ink-strong">{formatInrExact(p.amount)}</span> · <span className="tabular-nums">{fmtDateTime(p.recordedAt)}</span>
                  <span className="block text-ink-subtle">
                    by {p.recordedByName ?? "Not on record"} · Collection person: {p.collectionPerson ?? "Unassigned"}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
      {canRecord && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={pending || busy}
            onClick={onPaymentDone}
            aria-label={`Payment done for ${companyName}`}
            className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[12px] font-semibold hover:bg-[#DCFCE7] disabled:opacity-50"
            style={{ borderColor: "#A7F3D0", color: "#047857", background: "#ECFDF5" }}
          >
            <CheckCircle2 size={13} aria-hidden /> Payment Done
          </button>
          {commitmentId && (
            <button
              type="button"
              disabled={pending || busy}
              aria-expanded={open}
              onClick={() => {
                setOpen((o) => !o);
                setError(null);
                setSaved(null);
              }}
              aria-label={`Partial payment received from ${companyName}`}
              className="h-7 rounded-md border border-hairline-strong bg-white px-2 text-[12px] font-semibold text-ink-strong hover:bg-[#F6FAFD] disabled:opacity-50"
            >
              Partial Payment Received
            </button>
          )}
        </div>
      )}
      {canRecord && open && commitmentId && (
        <form onSubmit={(e) => void save(e)} noValidate className="mt-1.5">
          <span className="flex gap-1.5">
            <input
              type="text"
              inputMode="decimal"
              autoFocus
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                // A different amount is a different save; an unchanged retry keeps its token.
                setToken(newToken());
              }}
              disabled={busy}
              placeholder="Amount received (₹)"
              aria-label={`Amount received from ${companyName}`}
              className="h-7 w-[150px] rounded-md border border-hairline-strong bg-white px-2 text-[13px] tabular-nums text-ink-strong"
            />
            <button type="submit" disabled={busy} className="h-7 rounded-md px-2.5 text-[12px] font-semibold text-white disabled:opacity-50" style={{ background: "#0076D9" }}>
              {busy ? "Saving…" : "Save"}
            </button>
          </span>
          <span className="mt-0.5 block text-[12px] text-ink-subtle">
            Remaining amount: <span className="tabular-nums">{formatInrExact(remaining)}</span>
          </span>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-1 text-[11.5px] font-semibold text-[#B91C1C]">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="mt-1 text-[11.5px] font-semibold text-[#047857]">
          {saved}
        </p>
      )}
    </div>
  );
}
