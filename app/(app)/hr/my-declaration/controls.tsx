"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Printer, Upload } from "lucide-react";
import { fireToast } from "@/lib/toast";
import { btnPrimary, btnSecondary } from "@/components/hr/ui";
import { uploadSelfFile } from "@/components/hr/self/upload";
import { agreeDeclaration } from "../self-actions/declaration";

const GRADIENT = "linear-gradient(135deg, #5982FF, #2C4EE2)";

export function PrintButton() {
  return (
    <button type="button" className={`${btnPrimary} max-sm:w-full`} style={{ background: GRADIENT }} onClick={() => window.print()} title="Choose Save as PDF in the print window to download a PDF">
      <Printer size={15} aria-hidden /> Print / Download PDF
    </button>
  );
}

export function AgreeButton() {
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  return (
    <button
      type="button"
      className={`${btnPrimary} max-sm:w-full`}
      style={{ background: GRADIENT }}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await agreeDeclaration();
          fireToast(res.ok ? { type: "success", message: "Recorded." } : { type: "error", message: res.error });
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      <Check size={15} aria-hidden /> I have read and agree to this declaration
    </button>
  );
}

export function UploadSigned({ employeeId, name, replace }: { employeeId: string; name: string; replace: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  return (
    <label className={`${btnSecondary} cursor-pointer whitespace-nowrap ${busy ? "opacity-50" : ""}`}>
      <Upload size={15} aria-hidden /> {busy ? "Uploading..." : replace ? "Upload again" : "Upload scan"}
      <input
        type="file"
        className="sr-only"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        aria-label={`Upload signed declaration for ${name}`}
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const data = new FormData();
          data.set("purpose", "declaration");
          data.set("employeeId", employeeId);
          data.set("field", "signed_copy");
          data.set("file", file);
          setBusy(true);
          try {
            const res = await uploadSelfFile(data);
            fireToast(res.ok ? { type: "success", message: "Signed copy filed." } : { type: "error", message: res.error });
            router.refresh();
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}
