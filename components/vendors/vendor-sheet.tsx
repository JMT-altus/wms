"use client";

import * as React from "react";
import type { PlannedVendor } from "@/lib/vendors/vendor-import-plan";

/**
 * The Bulk Import sheet: every row of the file, every column of the template (or only those with data), with Vendor
 * name frozen at the left. Only the cells in view are drawn — a file of 5,000 rows and 463 columns is still a couple of
 * hundred cells in the page — and a cell can be typed into.
 */

export const ROW_H = 30;
const HEAD_H = 36;
const OVERSCAN = 4;

export interface SheetColumn {
  heading: string;
  /** The cell's index in a row. */
  index: number;
  width: number;
}

export const columnWidth = (heading: string) => Math.min(240, Math.max(110, Math.round(heading.length * 7.4) + 26));

const FROZEN: { key: "row" | "status" | "name"; label: string; width: number }[] = [
  { key: "row", label: "Row", width: 58 },
  { key: "status", label: "Preview", width: 170 },
  { key: "name", label: "$Name (Vendor name)", width: 250 },
];
const FROZEN_W = FROZEN.reduce((n, c) => n + c.width, 0);

export interface SheetRow {
  rowNo: number;
  cells: string[];
}

function statusOf(p: PlannedVendor | undefined): { text: string; tone: string; title: string } {
  if (!p) return { text: "", tone: "var(--color-ink-muted)", title: "" };
  const flags = [p.dupGstin ? "Duplicate GSTIN" : "", p.possibleDuplicate ? "Possible duplicate" : "", p.alsoCustomer ? "Also a customer" : ""].filter(Boolean);
  const tail = flags.length ? ` · ${flags.join(" · ")}` : "";
  switch (p.action) {
    case "new":
      return { text: `New${tail}`, tone: "var(--color-green-deep, #166534)", title: `Will be saved as a new vendor${tail}` };
    case "existing":
      return { text: `Saved${p.match?.code ? ` · ${p.match.code}` : ""}`, tone: "var(--color-slate-deep)", title: `Already saved as ${p.match?.name}${p.match?.by === "tally" ? " (same Tally ID)" : " (same name)"}${p.match?.note ? `. ${p.match.note}` : ""}` };
    case "repeat":
      return { text: `Repeat of row ${p.repeatOf}`, tone: "var(--color-amber-deep)", title: p.reason ?? "" };
    default:
      return { text: "Cannot import", tone: "var(--color-red-deep)", title: p.reason ?? "" };
  }
}

export function VendorSheet({
  rows,
  columns,
  nameIndex,
  plannedByRow,
  notesByRow,
  onEdit,
  height = 460,
}: {
  rows: readonly SheetRow[];
  columns: readonly SheetColumn[];
  nameIndex: number;
  plannedByRow: ReadonlyMap<number, PlannedVendor>;
  /** Row → heading → why the value was left blank. */
  notesByRow: ReadonlyMap<number, ReadonlyMap<string, string>>;
  onEdit: (rowNo: number, index: number, value: string) => void;
  height?: number;
}) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState({ top: 0, left: 0, width: 1100, height });
  const frame = React.useRef(0);
  const measure = React.useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setView({ top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth || 1100, height: el.clientHeight || height });
  }, [height]);
  React.useEffect(() => {
    measure();
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  };

  const starts = React.useMemo(() => {
    const out: number[] = [];
    let x = 0;
    for (const c of columns) {
      out.push(x);
      x += c.width;
    }
    out.push(x);
    return out;
  }, [columns]);
  const totalW = FROZEN_W + (starts[starts.length - 1] ?? 0);
  const totalH = HEAD_H + rows.length * ROW_H;

  const firstRow = Math.max(0, Math.floor(view.top / ROW_H) - OVERSCAN);
  const lastRow = Math.min(rows.length - 1, Math.ceil((view.top + view.height) / ROW_H) + OVERSCAN);
  const leftEdge = view.left;
  const rightEdge = view.left + view.width - FROZEN_W;
  let firstCol = 0;
  while (firstCol < columns.length && starts[firstCol + 1]! <= leftEdge) firstCol++;
  let lastCol = firstCol;
  while (lastCol < columns.length - 1 && starts[lastCol + 1]! < rightEdge) lastCol++;
  firstCol = Math.max(0, firstCol - 1);
  lastCol = Math.min(columns.length - 1, lastCol + 1);

  const [editing, setEditing] = React.useState<{ rowNo: number; index: number } | null>(null);
  const [draft, setDraft] = React.useState("");
  const startEdit = (rowNo: number, index: number, value: string) => {
    setEditing({ rowNo, index });
    setDraft(value);
  };
  const commit = () => {
    if (!editing) return;
    onEdit(editing.rowNo, editing.index, draft);
    setEditing(null);
  };

  const cell = (r: SheetRow, index: number, heading: string, style: React.CSSProperties, key: string) => {
    const value = r.cells[index] ?? "";
    const note = notesByRow.get(r.rowNo)?.get(heading);
    const isEditing = editing?.rowNo === r.rowNo && editing.index === index;
    return (
      <div
        key={key}
        role="gridcell"
        data-sheet-cell=""
        title={note ? `${heading}: ${note}` : value || undefined}
        onDoubleClick={() => startEdit(r.rowNo, index, value)}
        onKeyDown={(e) => {
          if (!isEditing && (e.key === "Enter" || e.key === "F2")) startEdit(r.rowNo, index, value);
        }}
        tabIndex={0}
        className="absolute px-2 truncate border-r border-b outline-none focus:ring-2"
        style={{ ...style, height: ROW_H, lineHeight: `${ROW_H - 1}px`, fontSize: 12.5, borderColor: "var(--color-hairline)", background: note ? "var(--color-amber-bg)" : style.background ?? "var(--color-surface-card)", boxShadow: note ? "inset 3px 0 0 var(--color-amber)" : undefined }}
      >
        {isEditing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setEditing(null);
            }}
            className="w-full h-[26px] px-1 rounded border outline-none"
            style={{ borderColor: "var(--color-hairline-strong)", fontSize: 12.5 }}
          />
        ) : (
          value
        )}
      </div>
    );
  };

  const drawn: React.ReactNode[] = [];
  for (let i = firstRow; i <= lastRow; i++) {
    const r = rows[i]!;
    const y = HEAD_H + i * ROW_H;
    for (let c = firstCol; c <= lastCol; c++) {
      const col = columns[c];
      if (!col) continue;
      drawn.push(cell(r, col.index, col.heading, { left: FROZEN_W + starts[c]!, top: y, width: col.width }, `${r.rowNo}:${col.index}`));
    }
    // Frozen at the left: row, preview, vendor name.
    let x = view.left;
    const status = statusOf(plannedByRow.get(r.rowNo));
    drawn.push(
      <div key={`${r.rowNo}:row`} className="absolute px-2 border-r border-b text-ink-muted tabular-nums" style={{ left: x, top: y, width: FROZEN[0]!.width, height: ROW_H, lineHeight: `${ROW_H - 1}px`, fontSize: 12, zIndex: 2, background: "var(--color-surface-soft)", borderColor: "var(--color-hairline)" }}>
        {r.rowNo}
      </div>,
    );
    x += FROZEN[0]!.width;
    drawn.push(
      <div key={`${r.rowNo}:status`} title={status.title} className="absolute px-2 border-r border-b truncate font-semibold" style={{ left: x, top: y, width: FROZEN[1]!.width, height: ROW_H, lineHeight: `${ROW_H - 1}px`, fontSize: 11.5, zIndex: 2, color: status.tone, background: "var(--color-surface-card)", borderColor: "var(--color-hairline)" }}>
        {status.text}
      </div>,
    );
    x += FROZEN[1]!.width;
    drawn.push(cell(r, nameIndex, "$Name", { left: x, top: y, width: FROZEN[2]!.width, zIndex: 2, fontWeight: 600, boxShadow: "2px 0 0 var(--color-hairline-strong)" } as React.CSSProperties, `${r.rowNo}:name`));
  }
  // The heading row, kept at the top.
  for (let c = firstCol; c <= lastCol; c++) {
    const col = columns[c];
    if (!col) continue;
    drawn.push(
      <div key={`h:${col.index}`} role="columnheader" className="absolute px-2 truncate border-r border-b font-bold" title={col.heading} style={{ left: FROZEN_W + starts[c]!, top: view.top, width: col.width, height: HEAD_H, lineHeight: `${HEAD_H - 1}px`, fontSize: 12, zIndex: 3, background: "var(--color-surface-soft)", borderColor: "var(--color-hairline-strong)" }}>
        {col.heading}
      </div>,
    );
  }
  let hx = view.left;
  for (const f of FROZEN) {
    drawn.push(
      <div key={`h:${f.key}`} role="columnheader" className="absolute px-2 truncate border-r border-b font-bold" style={{ left: hx, top: view.top, width: f.width, height: HEAD_H, lineHeight: `${HEAD_H - 1}px`, fontSize: 12, zIndex: 4, background: "var(--color-surface-soft)", borderColor: "var(--color-hairline-strong)", color: f.key === "name" ? "var(--color-red-deep)" : undefined }}>
        {f.label}
      </div>,
    );
    hx += f.width;
  }

  return (
    <div ref={scroller} onScroll={onScroll} role="grid" aria-rowcount={rows.length} aria-colcount={columns.length + FROZEN.length} className="relative overflow-auto rounded-section border border-hairline bg-surface-card" style={{ height }}>
      <div style={{ position: "relative", width: totalW, height: totalH }}>{drawn}</div>
    </div>
  );
}
