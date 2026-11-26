"use client";
import { useEffect, useRef, useState, useCallback } from "react";

const ACTIVITY_EVENTS = [
  "mousemove",
  "keydown",
  "click",
  "scroll",
  "touchstart",
] as const;

interface Props {
  /** Milliseconds of inactivity before onTimeout fires. */
  timeoutMs: number;
  /** Milliseconds before timeout when the warning toast appears. Default: a fifth of the timeout, from 30 s to 3 min. */
  warningMs?: number;
  /** Called once when the idle window elapses without activity. */
  onTimeout: () => void;
}

/**
 * The last activity in ANY tab of the WMS on this browser. Signing out ends the session for every tab, so a tab left
 * idle must not sign out someone working in another: each tab records its activity here, hears the others' (the
 * `storage` event), and checks it again before signing out.
 */
export const LAST_ACTIVITY_KEY = "wms:last-activity";
function sharedActivity(): number | null {
  try {
    const t = Number(window.localStorage.getItem(LAST_ACTIVITY_KEY));
    // A time in the future can't be real activity (a clock change): it is ignored.
    return Number.isFinite(t) && t > 0 && t <= Date.now() + 5_000 ? t : null;
  } catch {
    return null;
  }
}
function shareActivity(t: number) {
  try {
    window.localStorage.setItem(LAST_ACTIVITY_KEY, String(t));
  } catch {
    // No storage: this tab counts only its own activity.
  }
}
export const defaultWarningMs = (timeoutMs: number) => Math.min(180_000, Math.max(30_000, Math.round(timeoutMs / 5)));

export function IdleTimer({ timeoutMs, warningMs, onTimeout }: Props) {
  const warnMs = warningMs ?? defaultWarningMs(timeoutMs);
  const [warning, setWarning] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warnRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastResetRef = useRef<number>(0);
  const firedRef = useRef(false);
  const scheduleRef = useRef<(idleSoFar?: number) => void>(() => {});

  /** Starts the idle window again, `idleSoFar` ms of it already gone (another tab's activity that long ago). */
  const schedule = useCallback((idleSoFar = 0) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (warnRef.current) clearTimeout(warnRef.current);
    setWarning(false);
    firedRef.current = false;
    warnRef.current = setTimeout(
      () => setWarning(true),
      Math.max(0, timeoutMs - warnMs - idleSoFar),
    );
    timerRef.current = setTimeout(() => {
      if (firedRef.current) return;
      // Someone was active in another tab since: the window runs from then, not from this tab's last activity.
      const last = sharedActivity();
      const idle = last === null ? Infinity : Date.now() - last;
      if (idle < timeoutMs - 1_000) {
        scheduleRef.current(idle);
        return;
      }
      firedRef.current = true;
      onTimeout();
    }, Math.max(0, timeoutMs - idleSoFar));
  }, [timeoutMs, warnMs, onTimeout]);
  useEffect(() => {
    scheduleRef.current = schedule;
  }, [schedule]);

  const onActivity = useCallback(() => {
    const now = Date.now();
    if (now - lastResetRef.current < 1000) return; // throttle
    lastResetRef.current = now;
    shareActivity(now);
    schedule();
  }, [schedule]);

  useEffect(() => {
    schedule();
    const onOtherTab = (e: StorageEvent) => {
      if (e.key !== LAST_ACTIVITY_KEY) return;
      const last = sharedActivity();
      if (last !== null) schedule(Math.max(0, Date.now() - last));
    };
    for (const ev of ACTIVITY_EVENTS) {
      document.addEventListener(ev, onActivity, { capture: true, passive: true });
    }
    window.addEventListener("storage", onOtherTab);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (warnRef.current) clearTimeout(warnRef.current);
      for (const ev of ACTIVITY_EVENTS) {
        document.removeEventListener(ev, onActivity, { capture: true });
      }
      window.removeEventListener("storage", onOtherTab);
    };
  }, [schedule, onActivity]);

  if (!warning) return null;
  return (
    <div
      role="alert"
      className="fixed bottom-6 right-6 z-50 max-w-sm rounded-section border border-hairline bg-surface-card shadow-lg p-4 flex items-center gap-3"
      style={{ boxShadow: "0 24px 48px -16px rgba(15,23,42,0.18)" }}
    >
      <div className="flex-1 text-body">
        <strong className="block">You&apos;ll be signed out shortly.</strong>
        <span className="text-ink-subtle text-[13px]">
          No activity in the last few minutes.
        </span>
      </div>
      <button
        type="button"
        onClick={() => {
          lastResetRef.current = Date.now();
          shareActivity(lastResetRef.current);
          schedule();
        }}
        className="px-3 py-2 rounded-md bg-altus-red text-white text-[13px] font-bold whitespace-nowrap"
      >
        Stay signed in
      </button>
    </div>
  );
}
