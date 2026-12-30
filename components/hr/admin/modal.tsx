"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CenterDialog } from "@/components/ui/center-dialog";
import { fireToast } from "@/lib/toast";
import { HR_GRADIENT } from "./gradient";
import { btnPrimary, btnSecondary } from "../ui";

/** The HR create/edit popup: a form in the shared dialog, with Cancel and a submit button. */
export function FormModal({
  open,
  title,
  subtitle,
  submitLabel = "Save",
  busy,
  onClose,
  onSubmit,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  submitLabel?: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (data: FormData) => void;
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <CenterDialog
      open={open}
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      accentBar={HR_GRADIENT}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button type="submit" form={id} className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={busy}>{submitLabel}</button>
        </>
      }
    >
      <form
        id={id}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        {children}
      </form>
    </CenterDialog>
  );
}

/** Run a server action: one at a time, toast the outcome, refresh the page data. */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const run = async <R extends { ok: true } | { ok: false; error: string }>(action: () => Promise<R>, success?: string): Promise<R | null> => {
    setBusy(true);
    try {
      const res = await action();
      if (!res.ok) {
        fireToast({ type: "error", message: (res as { error: string }).error });
        return null;
      }
      if (success) fireToast({ type: "success", message: success });
      router.refresh();
      return res;
    } catch {
      fireToast({ type: "error", message: "Something went wrong. Try again." });
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
