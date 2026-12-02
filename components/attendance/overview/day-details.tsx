"use client";

import * as React from "react";
import { Clock3, LogIn, LogOut, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmtDate } from "@/lib/dates";
import type { DayDetail } from "./day-details-model";
import { BORDER, BORDER_SOFT, NAVY, SLATE, TONE } from "./theme";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** How long the card waits after the pointer leaves the date (or the card) before closing — long enough to cross the gap. */
const CLOSE_DELAY_MS = 120;

/**
 * A calendar date that shows its attendance details.
 *
 * Mouse: the card opens while the pointer is over the date and stays open while it is over the
 * date or the card. Touch (no hover): a tap opens it; tapping another date moves it there, and a
 * tap outside, Escape or the close button shuts it. Keyboard: Enter / Space toggles it.
 *
 * The card is portalled out of the calendar and kept inside the screen by the shared popover
 * (collision padding), so the calendar's scroll container and the screen edges never cut it off.
 */
export function DayDetailsTrigger({
  detail,
  className,
  style,
  ariaCurrent,
  children,
}: {
  detail: DayDetail;
  className: string;
  style: React.CSSProperties;
  ariaCurrent?: "date";
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  /** How the card was opened: a hover card closes itself; a tapped one shows a close button. */
  const [openedBy, setOpenedBy] = React.useState<"hover" | "tap">("hover");
  const lastPointer = React.useRef<string>("");
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = React.useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  const scheduleClose = React.useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }, [cancelClose]);
  React.useEffect(() => cancelClose, [cancelClose]);

  const isMouse = (e: React.PointerEvent) => e.pointerType === "mouse";
  const label = `${WEEKDAY[detail.weekday]} ${fmtDate(detail.date)} · ${detail.status}`;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        cancelClose();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-current={ariaCurrent}
          data-date={detail.date}
          className={className}
          style={style}
          onPointerEnter={(e) => {
            lastPointer.current = e.pointerType;
            if (!isMouse(e)) return;
            cancelClose();
            setOpenedBy("hover");
            setOpen(true);
          }}
          onPointerLeave={(e) => {
            if (isMouse(e)) scheduleClose();
          }}
          onPointerDown={(e) => {
            lastPointer.current = e.pointerType;
          }}
          onClick={(e) => {
            // With a mouse the card follows the pointer, so a click must not toggle it shut.
            // A keyboard press (detail 0) or a tap toggles it as usual.
            if (e.detail !== 0 && lastPointer.current === "mouse") {
              e.preventDefault();
              return;
            }
            setOpenedBy("tap");
          }}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={6}
        aria-label={`Attendance on ${label}`}
        data-testid="day-details"
        className="w-[248px] p-0 overflow-hidden"
        style={{
          background: "#FFFFFF",
          border: `1px solid ${BORDER}`,
          borderRadius: 14,
          boxShadow: "0 12px 32px -12px rgba(23, 43, 77, 0.28), 0 2px 6px -2px rgba(23, 43, 77, 0.08)",
        }}
        onPointerEnter={(e) => {
          if (isMouse(e)) cancelClose();
        }}
        onPointerLeave={(e) => {
          if (isMouse(e)) scheduleClose();
        }}
        // A hover card never takes the focus away from where the user is.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          if (openedBy === "hover") e.preventDefault();
        }}
      >
        <DayDetailsCard detail={detail} onClose={openedBy === "tap" ? () => setOpen(false) : undefined} />
      </PopoverContent>
    </Popover>
  );
}

/** The card itself: date and status, then check-in, check-out and hours, then the late / early marks. */
export function DayDetailsCard({ detail, onClose }: { detail: DayDetail; onClose?: () => void }) {
  const t = detail.tone;
  const missingIn = "No punch";
  // A check-out is "missing" only once there is a check-in to close; with neither, both read "No punch".
  const missingOut = detail.checkIn ? "No check-out" : "No punch";
  return (
    <div className="px-4 py-3.5 text-[13px]" style={{ color: NAVY }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[14px] font-bold tabular-nums leading-tight" data-testid="day-details-date">
            {WEEKDAY[detail.weekday]}, {fmtDate(detail.date)}
          </p>
          {detail.detail && (
            <p className="mt-0.5 text-[12px]" style={{ color: SLATE }} data-testid="day-details-detail">
              {detail.detail}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span
            className="rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] whitespace-nowrap"
            style={t ? { background: t.bg, color: t.fg, border: `1px solid ${t.solid}33` } : { background: "#F6F8FB", color: SLATE }}
            data-testid="day-details-status"
          >
            {detail.status}
          </span>
          {onClose && (
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="grid size-6 place-items-center rounded-md hover:bg-[#F3F6FA] focus-visible:outline-2 focus-visible:outline-[#0A6CFF]"
              style={{ color: SLATE }}
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
      </div>

      {detail.showPunches ? (
        <dl className="mt-3 grid gap-2 pt-3" style={{ borderTop: `1px solid ${BORDER_SOFT}` }}>
          <Row icon={<LogIn size={14} aria-hidden style={{ color: TONE.teal.solid }} />} label="Check-in" testId="day-details-in">
            {detail.checkIn ?? <Missing text={missingIn} />}
          </Row>
          <Row icon={<LogOut size={14} aria-hidden style={{ color: TONE.coral.solid }} />} label="Check-out" testId="day-details-out">
            {detail.checkOut ?? <Missing text={missingOut} />}
          </Row>
          <Row icon={<Clock3 size={14} aria-hidden style={{ color: SLATE }} />} label="Total hours" testId="day-details-hours" divider>
            {detail.hours ?? "—"}
          </Row>
        </dl>
      ) : (
        detail.note && (
          <p className="mt-3 pt-3 text-[12.5px]" style={{ color: SLATE, borderTop: `1px solid ${BORDER_SOFT}` }} data-testid="day-details-note">
            {detail.note}
          </p>
        )
      )}

      {(detail.late || detail.leftEarly) && (
        <div className="mt-3 flex flex-wrap gap-1.5" data-testid="day-details-marks">
          {detail.late && <Mark tone="amber">Late</Mark>}
          {detail.leftEarly && <Mark tone="coral">Left early</Mark>}
        </div>
      )}
    </div>
  );
}

function Row({ icon, label, testId, divider, children }: { icon: React.ReactNode; label: string; testId: string; divider?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-3${divider ? " pt-2" : ""}`} style={divider ? { borderTop: `1px solid ${BORDER_SOFT}` } : undefined}>
      <dt className="inline-flex items-center gap-2" style={{ color: SLATE }}>
        {icon}
        {label}
      </dt>
      <dd className="font-bold tabular-nums" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

function Missing({ text }: { text: string }) {
  return (
    <span className="font-semibold" style={{ color: TONE.amber.fg }}>
      {text}
    </span>
  );
}

function Mark({ tone, children }: { tone: "amber" | "coral"; children: React.ReactNode }) {
  const t = TONE[tone];
  return (
    <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: t.bg, color: t.fg, border: `1px solid ${t.solid}40` }}>
      {children}
    </span>
  );
}
