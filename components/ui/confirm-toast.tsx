"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { closeConfirmToast, getConfirmToast, subscribeConfirmToast, type ConfirmRequest } from "@/lib/confirm";

/**
 * The card behind `confirmToast` / `promptToast`: bottom-right like the app's
 * toasts and built on the same tokens. It is a Radix dialog so that it stays
 * clickable and keyboard-reachable when another dialog is already open.
 */
export function ConfirmToastHost() {
  const request = useSyncExternalStore(subscribeConfirmToast, getConfirmToast, () => null);
  return request ? <Card key={request.message} request={request} /> : null;
}

function Card({ request }: { request: ConfirmRequest }) {
  const [value, setValue] = useState(request.kind === "prompt" ? request.defaultValue : "");
  const input = useRef<HTMLInputElement>(null);
  const [title, ...detail] = request.message.split("\n\n");
  const danger = request.kind === "confirm" && request.danger;
  const readOnly = request.kind === "prompt" && request.readOnly;

  function answer(ok: boolean) {
    closeConfirmToast();
    if (request.kind === "confirm") request.resolve(ok);
    else request.resolve(ok ? value : null);
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && answer(false)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1000] bg-[rgba(15,23,42,0.18)]" />
        <Dialog.Content
          role="alertdialog"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            if (!input.current) return;
            e.preventDefault();
            input.current.select();
          }}
          className="fixed bottom-5 right-5 z-[1001] w-[min(400px,calc(100vw-40px))] rounded-chip border border-hairline bg-surface-card p-4 shadow-lg focus:outline-none"
          style={{ borderLeft: `3px solid ${danger ? "#B91C1C" : "var(--color-altus-red)"}`, fontFamily: "var(--font-sans, system-ui)" }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              answer(true);
            }}
          >
            <Dialog.Title className="whitespace-pre-line break-words text-[14px] font-semibold text-ink-strong">{title}</Dialog.Title>
            {detail.length > 0 && <p className="mt-1.5 whitespace-pre-line text-[13px] text-ink-muted">{detail.join("\n\n")}</p>}
            {request.kind === "prompt" && (
              <input
                ref={input}
                value={value}
                readOnly={readOnly}
                onChange={(e) => setValue(e.target.value)}
                aria-label={title}
                className="mt-3 h-9 w-full rounded-cell border border-hairline-strong bg-white px-2.5 text-[13px] text-ink-strong focus:border-altus-red focus:outline-none"
              />
            )}
            <div className="mt-3.5 flex justify-end gap-2">
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => answer(false)}
                  className="h-9 rounded-pill border border-hairline-strong bg-white px-3.5 text-[13px] font-semibold text-ink-soft hover:bg-surface-soft"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="h-9 rounded-pill px-4 text-[13px] font-semibold text-white hover:brightness-105"
                style={{ background: danger ? "#B91C1C" : "var(--color-altus-red)" }}
              >
                {request.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
