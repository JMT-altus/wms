"use client";

import * as React from "react";
import { mailForm } from "@/app/(app)/hr/filled-forms/actions";
import { confirmToast } from "@/lib/confirm";
import { useAction } from "./modal";

export function MailButton({ source, id, person, className, children }: { source: "record" | "candidate"; id: string; person: string; className: string; children: React.ReactNode }) {
  const { busy, run } = useAction();
  return (
    <button type="button" className={className} disabled={busy} onClick={async () => {
      if (await confirmToast({ message: `Email this form to ${person}?`, confirmLabel: "Send" })) await run(() => mailForm(source, id), "Email sent.");
    }}>
      {children}
    </button>
  );
}
