"use client";

import * as React from "react";
import { signFirmPolicy } from "@/app/(app)/hr/policies/firm-actions";
import { HR_GRADIENT } from "./gradient";
import { btnPrimary, card, field, label } from "../ui";
import { useAction } from "./modal";

export function SignPolicy({ id, version }: { id: string; version: number }) {
  const [name, setName] = React.useState("");
  const [read, setRead] = React.useState(false);
  const { busy, run } = useAction();
  return (
    <form
      className={`${card} grid max-w-xl gap-3 border-l-4 !border-l-[#3B64FF] p-4 sm:p-5`}
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => signFirmPolicy(id, name, version), "Policy signed.");
      }}
    >
      <h2 className="text-[16px] font-bold text-ink-strong">Read &amp; sign</h2>
      <label className="flex items-start gap-2 text-[13.5px] text-ink-strong">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[#2C4EE2]" checked={read} onChange={(e) => setRead(e.target.checked)} />
        I have read and understood this policy and agree to follow it.
      </label>
      <label className={label}>Full name (your signature)<input className={field} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <button type="submit" className={`${btnPrimary} justify-self-start max-sm:w-full`} style={{ background: HR_GRADIENT }} disabled={busy || !read || name.trim().length < 2}>Sign policy</button>
    </form>
  );
}
