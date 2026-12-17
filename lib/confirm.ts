"use client";

/**
 * Themed replacement for `window.confirm` / `window.prompt`. Each call shows a
 * toast-styled card (rendered by `<ConfirmToastHost />` in the root layout) and
 * resolves when the user answers. Unlike `fireToast`, it never times out.
 */
export interface ConfirmOptions {
  /** The question. A blank line separates the heading from the detail. */
  message: string;
  confirmLabel?: string;
  /** Red confirm button, for actions that delete or can't be undone. */
  danger?: boolean;
}

export interface PromptOptions {
  message: string;
  defaultValue: string;
  confirmLabel?: string;
  /** Shows the value to be copied rather than edited, with no Cancel button. */
  readOnly?: boolean;
}

export type ConfirmRequest =
  | (ConfirmOptions & { kind: "confirm"; resolve: (ok: boolean) => void })
  | (PromptOptions & { kind: "prompt"; resolve: (value: string | null) => void });

let current: ConfirmRequest | null = null;
const listeners = new Set<() => void>();

function set(next: ConfirmRequest | null): void {
  current = next;
  listeners.forEach((notify) => notify());
}

/** Answer the open request as cancelled, so its caller is never left waiting. */
function dismiss(): void {
  if (current?.kind === "confirm") current.resolve(false);
  else current?.resolve(null);
}

export function confirmToast(options: ConfirmOptions): Promise<boolean> {
  dismiss();
  return new Promise((resolve) => set({ ...options, kind: "confirm", resolve }));
}

export function promptToast(options: PromptOptions): Promise<string | null> {
  dismiss();
  return new Promise((resolve) => set({ ...options, kind: "prompt", resolve }));
}

export function closeConfirmToast(): void {
  set(null);
}

export function subscribeConfirmToast(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getConfirmToast(): ConfirmRequest | null {
  return current;
}
