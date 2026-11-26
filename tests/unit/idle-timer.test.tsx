// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, act, cleanup } from "@testing-library/react";
import { IdleTimer, LAST_ACTIVITY_KEY, defaultWarningMs } from "@/components/auth/idle-timer";

describe("IdleTimer", () => {
  let onTimeout: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    onTimeout = vi.fn<() => void>();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("fires onTimeout after timeoutMs of no activity", () => {
    render(<IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("resets on user activity", () => {
    render(<IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />);
    act(() => { vi.advanceTimersByTime(9_000); });
    // The component throttles resets to once per second. We need to bypass that
    // for this test — advance real time before the fireEvent so the throttle gate opens.
    fireEvent.keyDown(document, { key: "a" });
    act(() => { vi.advanceTimersByTime(9_000); });
    expect(onTimeout).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("shows warning at timeoutMs - warningMs", () => {
    const { queryByText } = render(
      <IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />,
    );
    expect(queryByText(/Stay signed in/i)).toBeNull();
    act(() => { vi.advanceTimersByTime(8_000); });
    expect(queryByText(/Stay signed in/i)).not.toBeNull();
  });

  it("clears warning + resets when 'Stay signed in' clicked", () => {
    const { getByText, queryByText } = render(
      <IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />,
    );
    act(() => { vi.advanceTimersByTime(8_000); });
    fireEvent.click(getByText(/Stay signed in/i));
    expect(queryByText(/Stay signed in/i)).toBeNull();
    act(() => { vi.advanceTimersByTime(9_000); });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("activity in another WMS tab keeps this one signed in: signing out ends the session for every tab", () => {
    render(<IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />);
    act(() => { vi.advanceTimersByTime(9_000); });
    // Another tab records its activity; this tab hears it through the storage event.
    act(() => {
      window.localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
      window.dispatchEvent(new StorageEvent("storage", { key: LAST_ACTIVITY_KEY }));
    });
    act(() => { vi.advanceTimersByTime(9_000); });
    expect(onTimeout).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("checks the other tabs' activity again before signing out, even when no event arrived", () => {
    render(<IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />);
    act(() => { vi.advanceTimersByTime(5_000); });
    window.localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(onTimeout).not.toHaveBeenCalled(); // the other tab was active 5 s ago
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("records its own activity for the other tabs", () => {
    render(<IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />);
    act(() => { vi.advanceTimersByTime(3_000); });
    fireEvent.keyDown(document, { key: "a" });
    expect(Number(window.localStorage.getItem(LAST_ACTIVITY_KEY))).toBe(Date.now());
  });

  it("warns a few minutes ahead by default — two minutes before a ten-minute timeout", () => {
    expect([defaultWarningMs(60_000), defaultWarningMs(600_000), defaultWarningMs(3_600_000)]).toEqual([30_000, 120_000, 180_000]);
    const { queryByText } = render(<IdleTimer timeoutMs={600_000} onTimeout={onTimeout} />);
    act(() => { vi.advanceTimersByTime(479_000); });
    expect(queryByText(/Stay signed in/i)).toBeNull();
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(queryByText(/Stay signed in/i)).not.toBeNull();
  });

  it("cleans up listeners on unmount", () => {
    const removeSpy = vi.spyOn(document, "removeEventListener");
    const { unmount } = render(
      <IdleTimer timeoutMs={10_000} onTimeout={onTimeout} warningMs={2_000} />,
    );
    unmount();
    expect(removeSpy).toHaveBeenCalled();
  });
});
