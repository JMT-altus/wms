"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Send } from "lucide-react";
import { CenterDialog } from "@/components/ui/center-dialog";
import { createCandidate, shareInterviewLink } from "@/app/(app)/hr/pre-interview/actions";
import { fireToast } from "@/lib/toast";
import { HR_GRADIENT } from "@/components/hr/ui";
import { btnPrimary, btnSecondary, field, label } from "../ui";

export interface Person { firstName: string; lastName: string; phone: string; email: string }
const EMPTY: Person = { firstName: "", lastName: "", phone: "", email: "" };

/** "Share Interview Form Link" (mode share) and "New candidate" (mode create). */
export function PersonDialog({
  mode, open, onClose, initial, onCreated,
}: {
  mode: "share" | "create";
  open: boolean;
  onClose: () => void;
  initial?: Person;
  onCreated?: (id: string) => void;
}) {
  const router = useRouter();
  const [p, setP] = React.useState<Person>(initial ?? EMPTY);
  const [busy, setBusy] = React.useState(false);
  const [link, setLink] = React.useState("");
  const [emailError, setEmailError] = React.useState<string | null>(null);
  const share = mode === "share";
  const close = () => { setP(initial ?? EMPTY); setLink(""); onClose(); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (share) {
        const res = await shareInterviewLink(p);
        if (!res.ok) return fireToast({ type: "error", message: res.error });
        setLink(res.link);
        setEmailError(res.emailError);
        fireToast(res.emailError ? { type: "error", message: "Link created, but the email was not sent." } : { type: "success", message: "Link emailed." });
        router.refresh();
      } else {
        const res = await createCandidate(p);
        if (!res.ok) return fireToast({ type: "error", message: res.error });
        fireToast({ type: "success", message: res.existed ? "Already on file — opening that record." : "Candidate added." });
        close();
        onCreated?.(res.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const input = (key: keyof Person, text: string, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="block">
      <span className={label}>{text}</span>
      <input className={field} value={p[key]} onChange={(e) => setP({ ...p, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <CenterDialog open={open} onClose={close} accentBar={HR_GRADIENT} width={560}
      title={share ? "Share Interview Form Link" : "New candidate"}
      subtitle={share
        ? "They get their own Candidate Interview Form by email — no login, no password — and can come back to the same link to edit it, even after they submit."
        : "Start an evaluation before they fill the interview form. A candidate already on file under the same phone number is reused."}
    >
      {link ? (
        <div className="grid gap-3 p-6">
          {emailError && <p className="rounded-lg bg-[#E9F3FF] text-[#006693] px-3 py-2 text-[13px]">Email not sent: {emailError} Copy the link and send it yourself.</p>}
          <label className="block"><span className={label}>Personal link (shown only now)</span>
            <input className={field} readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <div className="flex flex-wrap justify-end gap-2 max-sm:[&>*]:flex-1">
            <button type="button" className={btnSecondary} onClick={() => void navigator.clipboard.writeText(link).then(() => fireToast({ type: "success", message: "Copied." }), () => fireToast({ type: "error", message: "Copy failed. Select the link and copy it." }))}>
              <Copy size={15} aria-hidden /> Copy link
            </button>
            <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} onClick={close}>Done</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4 p-6 sm:grid-cols-2">
          {input("firstName", "First name", { required: true, maxLength: 80, placeholder: "e.g. Priya" })}
          {input("lastName", "Last name", { maxLength: 80, placeholder: "e.g. Sharma" })}
          {input("phone", share ? "Cell number" : "Phone number (optional — used to match their form)", { type: "tel", maxLength: 30, placeholder: "e.g. 98XXXXXXXX" })}
          {share && input("email", "Email address", { type: "email", required: true })}
          <div className="flex flex-wrap justify-end gap-2 max-sm:[&>*]:flex-1 sm:col-span-2">
            <button type="button" className={btnSecondary} onClick={close}>Cancel</button>
            <button type="submit" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={busy || !p.firstName.trim()}>
              {share ? <><Send size={15} aria-hidden /> Share the link</> : "Add candidate"}
            </button>
          </div>
        </form>
      )}
    </CenterDialog>
  );
}
