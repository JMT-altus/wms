"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  FileSpreadsheet,
  Plus,
  Redo2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { CancelButton, Toggle } from "@/components/admin/master/drawer";
import { CenterDialog } from "@/components/ui/center-dialog";
import { KYC_ACCENT, KYC_ACCENT_SOFT } from "./kyc/tokens";
import { SheetCell, useDismiss } from "./sheet-cell";
import {
  CLIENT_BULK_COLUMNS,
  COLUMN_BY_KEY,
  groupedColumns,
  isBlankRow,
  orderColumns,
  validateCell,
  type ClientBulkOptions,
  type SheetRow,
} from "@/lib/forms/client-bulk-columns";
import {
  IMPORT_BATCH_SIZE,
  IMPORT_MAX_ROWS,
  outcomeWithoutServer,
  planImport,
  type ImportPlan,
  type PlannedRow,
  type RowOutcome,
} from "@/lib/forms/client-import-plan";
import { readCsv, readWorkbook, templateRows } from "@/lib/forms/client-import-file";
import {
  bulkImportClients,
  previewClientImport,
} from "@/app/(forms-module)/forms/client-kyc/actions";

/**
 * Bulk Import — Customers: a sheet you type into, paste into, or load the
 * template file into; then a preview; then the import, in batches.
 *
 * Nothing is saved until Import is clicked on the preview. The preview says
 * what will happen to every row — new, already saved, repeated, missing a
 * GSTIN, sharing a GSTIN, values that will be left blank — and the report
 * afterwards says what did, row by row, and downloads as Excel.
 *
 * Only Company is required. Any other cell that is not valid is shown amber:
 * the row still imports, that one value is left blank, and the report lists
 * it. The rules themselves are in lib/forms/client-import-plan.ts, which the
 * server runs again on every row.
 *
 * The sheet is the template: all 52 of its columns, in its order, empty ones
 * included, with Company frozen on the left while scrolling sideways. "Show
 * only columns with data" narrows the view to the columns some row fills (a
 * view only: nothing is dropped). A column can still be removed, and added
 * back from Columns. It shows 100 rows a page and takes up to 5,000 rows.
 */

/** Rows the sheet opens with — enough to paste into without pressing Add row. */
const INITIAL_ROWS = 12;
/** Rows drawn at once. A 5,000-row file is paged rather than drawn whole. */
const PAGE_SIZE = 100;
/** A batch is also cut short of the server's 1 MB request limit. */
const MAX_BATCH_CHARS = 700_000;
/** Every template column, in the template's order (lib/forms/client-bulk-columns.ts). */
const TEMPLATE_COLUMN_KEYS: readonly string[] = CLIENT_BULK_COLUMNS.map((c) => c.key);
/** The row-number column's width: Company is frozen just right of it. */
const ROW_NO_WIDTH = 52;

interface GridState {
  columns: string[];
  rows: SheetRow[];
  /**
   * Each row's number — what the sheet shows, and what the preview and the
   * report call it. For a file, the row Excel shows (the first customer is
   * row 2); for typed or pasted rows, 1, 2, 3…
   */
  rowNos: number[];
}

const blankRows = (n: number): SheetRow[] => Array.from({ length: n }, () => ({}));
const nextNos = (rowNos: readonly number[], n: number): number[] => {
  const last = rowNos.length > 0 ? rowNos[rowNos.length - 1]! : 0;
  return Array.from({ length: n }, (_, i) => last + i + 1);
};

const initialState = (): GridState => ({
  columns: [...TEMPLATE_COLUMN_KEYS],
  rows: blankRows(INITIAL_ROWS),
  rowNos: nextNos([], INITIAL_ROWS),
});

/** What is wrong in one row, cell by cell. `blocking` only for Company. */
type CellProblem = { message: string; blocking: boolean };

/** Per row object, so a keystroke re-checks one row, not 5,000. */
const problemCache = new WeakMap<SheetRow, Map<string, CellProblem>>();

function problemsOf(row: SheetRow, options: ClientBulkOptions): Map<string, CellProblem> {
  const hit = problemCache.get(row);
  if (hit) return hit;
  const out = new Map<string, CellProblem>();
  if (!isBlankRow(row)) {
    for (const [key, value] of Object.entries(row)) {
      const column = COLUMN_BY_KEY.get(key);
      if (!column || !value?.trim()) continue;
      const message = validateCell(column, value, options, row);
      if (message) out.set(key, { message, blocking: key === "name" });
    }
    if (!(row.name ?? "").trim()) out.set("name", { message: "Company is required.", blocking: true });
  }
  problemCache.set(row, out);
  return out;
}

type Stage = "edit" | "preview" | "running" | "report";

/* ── Entry point ─────────────────────────────────────────────────────────── */

export function ClientBulkImport({ options }: { options: ClientBulkOptions }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Bulk Import"
        className="shrink-0 inline-flex items-center gap-1.5 rounded-chip px-3.5 h-10 text-[14px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap transition-colors hover:border-hairline-strong hover:text-ink-strong"
      >
        <Upload size={15} strokeWidth={2.3} className="shrink-0" />
        Bulk Import
      </button>
      {open && <BulkImportSheet options={options} onClose={() => setOpen(false)} />}
    </>
  );
}

/* ── The sheet ───────────────────────────────────────────────────────────── */

function BulkImportSheet({
  options,
  onClose,
}: {
  options: ClientBulkOptions;
  onClose: () => void;
}) {
  const router = useRouter();

  const [state, setState] = React.useState<GridState>(initialState);
  /**
   * Undo/redo over whole grid snapshots. A snapshot is the row array, whose
   * rows are shared with the next one, so even a 5,000-row sheet costs one
   * array per step.
   */
  const [past, setPast] = React.useState<GridState[]>([]);
  const [future, setFuture] = React.useState<GridState[]>([]);
  /** Consecutive edits to one cell coalesce, so Ctrl+Z is not per-keystroke. */
  const lastEdit = React.useRef<string | null>(null);

  const [stage, setStage] = React.useState<Stage>("edit");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  /** Why an uploaded file was refused: its headings, column by column. */
  const [headingProblems, setHeadingProblems] = React.useState<string[] | null>(null);
  const [page, setPage] = React.useState(0);

  const [plan, setPlan] = React.useState<ImportPlan | null>(null);
  const [mode, setMode] = React.useState<"skip" | "fill">("skip");
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null);
  const [outcomes, setOutcomes] = React.useState<RowOutcome[] | null>(null);
  const stopRef = React.useRef(false);

  const [active, setActive] = React.useState<{ r: number; c: number } | null>(null);
  const cellRefs = React.useRef(new Map<string, HTMLElement>());
  const fileRef = React.useRef<HTMLInputElement>(null);

  const columns = React.useMemo(
    () => state.columns.map((k) => COLUMN_BY_KEY.get(k)!).filter(Boolean),
    [state.columns],
  );
  /** "Show only columns with data": off by default. A view, never a removal. */
  const [onlyFilled, setOnlyFilled] = React.useState(false);
  const filledKeys = React.useMemo(() => {
    const out = new Set<string>();
    for (const row of state.rows) for (const [k, v] of Object.entries(row)) if (v?.trim()) out.add(k);
    return out;
  }, [state.rows]);
  /** The columns on screen: Company always, the rest unless the switch hides an empty one. */
  const shown = React.useMemo(
    () => (onlyFilled ? columns.filter((c) => c.required || filledKeys.has(c.key)) : columns),
    [columns, onlyFilled, filledKeys],
  );

  const pages = Math.max(1, Math.ceil(state.rows.length / PAGE_SIZE));
  const pageStart = Math.min(page, pages - 1) * PAGE_SIZE;
  const pageRows = state.rows.slice(pageStart, pageStart + PAGE_SIZE);

  /* ── Mutation, with history ────────────────────────────────────────────── */

  const commit = React.useCallback(
    (next: GridState | ((prev: GridState) => GridState), coalesceKey?: string) => {
      setState((prev) => {
        const value = typeof next === "function" ? next(prev) : next;
        const coalesce = coalesceKey != null && coalesceKey === lastEdit.current;
        if (!coalesce) setPast((p) => [...p.slice(-99), prev]);
        lastEdit.current = coalesceKey ?? null;
        return value;
      });
      setFuture([]);
      setPlan(null);
    },
    [],
  );

  const undo = React.useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1]!;
      setState((current) => {
        setFuture((f) => [current, ...f]);
        return previous;
      });
      lastEdit.current = null;
      return p.slice(0, -1);
    });
  }, []);

  const redo = React.useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0]!;
      setState((current) => {
        setPast((p) => [...p, current]);
        return next;
      });
      lastEdit.current = null;
      return f.slice(1);
    });
  }, []);

  const setCell = React.useCallback(
    (r: number, key: string, value: string) => {
      commit(
        (prev) => {
          const rows = [...prev.rows];
          rows[r] = { ...rows[r], [key]: value };
          return { ...prev, rows };
        },
        `${r}:${key}`,
      );
    },
    [commit],
  );

  const addRows = React.useCallback(
    (n: number) => {
      commit((prev) => {
        const add = Math.max(0, Math.min(n, IMPORT_MAX_ROWS - prev.rows.length));
        return {
          ...prev,
          rows: [...prev.rows, ...blankRows(add)],
          rowNos: [...prev.rowNos, ...nextNos(prev.rowNos, add)],
        };
      });
    },
    [commit],
  );

  const removeRow = React.useCallback(
    (r: number) => {
      commit((prev) =>
        prev.rows.length === 1
          ? { ...prev, rows: blankRows(1), rowNos: [1] }
          : {
              ...prev,
              rows: prev.rows.filter((_, i) => i !== r),
              rowNos: prev.rowNos.filter((_, i) => i !== r),
            },
      );
    },
    [commit],
  );

  const addColumn = React.useCallback(
    (key: string) => {
      commit((prev) =>
        prev.columns.includes(key)
          ? prev
          : { ...prev, columns: orderColumns([...prev.columns, key]) },
      );
    },
    [commit],
  );

  /** Every column of one group at once — one history entry, not eight. */
  const addColumns = React.useCallback(
    (keys: string[]) => {
      commit((prev) => {
        const next = keys.filter((k) => !prev.columns.includes(k));
        return next.length === 0
          ? prev
          : { ...prev, columns: orderColumns([...prev.columns, ...next]) };
      });
    },
    [commit],
  );

  const removeColumn = React.useCallback(
    (key: string) => {
      commit((prev) => ({
        ...prev,
        columns: prev.columns.filter((k) => k !== key),
        // Drop the values too: a hidden column silently importing is exactly
        // the surprise this sheet exists to remove.
        rows: prev.rows.map((row) => {
          if (!(key in row)) return row;
          const { [key]: _drop, ...rest } = row;
          return rest;
        }),
      }));
    },
    [commit],
  );

  /* ── Validation ────────────────────────────────────────────────────────── */

  /** Across every row, not just this page. */
  const summary = React.useMemo(() => {
    let filled = 0;
    let blocked = 0;
    let warned = 0;
    for (const row of state.rows) {
      if (isBlankRow(row)) continue;
      filled++;
      const problems = problemsOf(row, options);
      if ([...problems.values()].some((p) => p.blocking)) blocked++;
      else if (problems.size > 0) warned++;
    }
    return { filled, blocked, warned };
  }, [state.rows, options]);

  /** The first few problems, for the list under the sheet. */
  const problemList = React.useMemo(() => {
    const out: { rowNo: number; label: string; message: string; blocking: boolean }[] = [];
    for (let r = 0; r < state.rows.length && out.length < 60; r++) {
      for (const [key, p] of problemsOf(state.rows[r]!, options)) {
        out.push({
          rowNo: state.rowNos[r] ?? r + 1,
          label: COLUMN_BY_KEY.get(key)?.label ?? key,
          message: p.message,
          blocking: p.blocking,
        });
      }
    }
    return out;
  }, [state.rows, state.rowNos, options]);

  /* ── Keyboard + paste ──────────────────────────────────────────────────── */

  const focusCell = React.useCallback((r: number, c: number) => {
    const el = cellRefs.current.get(`${r}:${c}`);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
  }, []);

  function onGridKeyDown(e: React.KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (!active) return;
    const { r, c } = active;
    if (e.key === "ArrowDown" || e.key === "Enter") {
      if (r + 1 < pageStart + pageRows.length) {
        e.preventDefault();
        focusCell(r + 1, c);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (r > pageStart) {
        e.preventDefault();
        focusCell(r - 1, c);
      }
    }
  }

  /**
   * Paste a block copied from Excel: tab-separated cells, newline-separated
   * rows. A single-cell paste is left to the browser.
   */
  function onGridPaste(e: React.ClipboardEvent) {
    if (!active) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text || (!text.includes("\t") && !text.trim().includes("\n"))) return;
    e.preventDefault();

    const matrix = text
      .replace(/\r\n?/g, "\n")
      .replace(/\n$/, "")
      .split("\n")
      .map((line) => line.split("\t"));

    commit((prev) => {
      const rows = [...prev.rows];
      const rowNos = [...prev.rowNos];
      const needed = Math.min(active.r + matrix.length, IMPORT_MAX_ROWS);
      if (needed > rows.length) {
        const add = needed - rows.length;
        rows.push(...blankRows(add));
        rowNos.push(...nextNos(rowNos, add));
      }
      matrix.forEach((line, dr) => {
        const r = active.r + dr;
        if (r >= rows.length) return;
        const row = { ...rows[r] };
        line.forEach((value, dc) => {
          const column = shown[active.c + dc]?.key;
          if (column) row[column] = value.trim();
        });
        rows[r] = row;
      });
      return { ...prev, rows, rowNos };
    });
    lastEdit.current = null;
    if (active.r + matrix.length > IMPORT_MAX_ROWS) {
      setError(`The sheet takes up to ${IMPORT_MAX_ROWS.toLocaleString("en-IN")} rows; the rest of the paste was left out.`);
    }
  }

  /* ── Template + file ───────────────────────────────────────────────────── */

  /** The template: all 52 columns, with dropdowns from the live masters. */
  function downloadTemplate() {
    const a = document.createElement("a");
    a.href = "/forms/client-kyc/client-template.xlsx";
    a.rel = "noopener";
    a.click();
  }

  /**
   * Load the template file into the sheet.
   *
   * Only a file with the template's 52 headings, in order, is taken: its
   * columns are read by position, so a column out of place would put every
   * value under the wrong field. A refused file loads nothing, and the
   * columns that are wrong are listed.
   */
  async function onFile(file: File) {
    setError(null);
    setHeadingProblems(null);
    try {
      let read;
      if (/\.xlsx?$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        read = readWorkbook(XLSX, await file.arrayBuffer());
        if ("error" in read) {
          setError(read.error);
          return;
        }
      } else {
        read = readCsv(await file.text());
      }

      const mapped = templateRows(read);
      if (!mapped.ok) {
        setHeadingProblems(mapped.problems);
        return;
      }
      if (mapped.rows.length === 0) {
        setError("That file has the headings but no customers under them.");
        return;
      }
      if (mapped.rows.length > IMPORT_MAX_ROWS) {
        setError(
          `That file has ${mapped.rows.length.toLocaleString("en-IN")} customers — import up to ${IMPORT_MAX_ROWS.toLocaleString("en-IN")} at a time.`,
        );
        return;
      }

      // All 52 template columns, in order, empty ones included — a column the
      // file leaves blank on every row is still part of the template.
      const rowNos = mapped.rows.map((r) => r.rowNo);
      commit({
        columns: [...TEMPLATE_COLUMN_KEYS],
        rows: [...mapped.rows.map((r) => r.row), ...blankRows(3)],
        rowNos: [...rowNos, ...nextNos(rowNos, 3)],
      });
      setPage(0);
      setOutcomes(null);
    } catch (err) {
      setError(`Could not read that file: ${(err as Error).message}`);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  /* ── Preview ───────────────────────────────────────────────────────────── */

  /** Every filled row, with its number: the sheet's columns (a removed column's values go with it). */
  function filledRows(): { rowNo: number; row: SheetRow }[] {
    const out: { rowNo: number; row: SheetRow }[] = [];
    state.rows.forEach((row, r) => {
      if (isBlankRow(row)) return;
      const values: SheetRow = {};
      for (const c of columns) {
        const v = (row[c.key] ?? "").trim();
        if (v) values[c.key] = v;
      }
      out.push({ rowNo: state.rowNos[r] ?? r + 1, row: values });
    });
    return out;
  }

  async function onPreview() {
    const rows = filledRows();
    if (rows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await previewClientImport({
        names: rows.map((r) => r.row.name ?? "").filter(Boolean),
        gstins: rows.map((r) => r.row.gstin ?? "").filter(Boolean),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPlan(planImport(rows, options, res.matches, res.owners));
      setStage("preview");
    } catch (err) {
      setError(`Could not check the rows: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  /* ── Import, in batches ────────────────────────────────────────────────── */

  async function onImport() {
    if (!plan) return;
    stopRef.current = false;
    setStage("running");
    setError(null);

    const done: RowOutcome[] = [];
    const send: PlannedRow[] = [];
    for (const r of plan.rows) {
      const local = outcomeWithoutServer(r);
      if (local) done.push(local);
      else send.push(r);
    }
    // The raw cells go up, not the cleaned ones: the server cleans every row
    // again, and never trusts the browser's version of it.
    const raw = new Map(filledRows().map((r) => [r.rowNo, r.row]));
    const batches = cutBatches(send.map((r) => ({ rowNo: r.rowNo, values: raw.get(r.rowNo) ?? r.values })));
    setProgress({ done: 0, total: send.length });

    let sent = 0;
    for (const batch of batches) {
      if (stopRef.current) {
        for (const r of batch) {
          done.push({
            rowNo: r.rowNo,
            company: r.values.name ?? "",
            status: "skipped",
            reason: "Not imported: the import was stopped before this row was sent.",
          });
        }
        continue;
      }
      done.push(...(await sendBatch(mode, batch)));
      sent += batch.length;
      setProgress({ done: sent, total: send.length });
    }

    done.sort((a, b) => a.rowNo - b.rowNo);
    setOutcomes(done);
    setStage("report");
    router.refresh();
  }

  const close = () => {
    if (stage === "running") return; // finish or stop the batches first
    onClose();
  };

  /* ── Render ────────────────────────────────────────────────────────────── */

  const footer =
    stage === "edit" ? (
      <>
        <CancelButton onClick={close} />
        <button
          type="button"
          onClick={onPreview}
          disabled={busy || summary.filled === 0}
          className="rounded-xl px-5 py-2.5 text-white font-bold disabled:opacity-50"
          style={{ fontSize: 14.5, background: KYC_ACCENT }}
        >
          {busy ? "Checking…" : `Preview import (${summary.filled.toLocaleString("en-IN")} row${summary.filled === 1 ? "" : "s"})`}
        </button>
      </>
    ) : stage === "preview" && plan ? (
      <>
        <button
          type="button"
          onClick={() => setStage("edit")}
          className="rounded-xl px-4 py-2.5 font-semibold text-ink-soft border border-hairline bg-surface-card"
          style={{ fontSize: 14 }}
        >
          Back to the sheet
        </button>
        <button
          type="button"
          onClick={onImport}
          disabled={toImport(plan, mode) === 0}
          className="rounded-xl px-5 py-2.5 text-white font-bold disabled:opacity-50"
          style={{ fontSize: 14.5, background: KYC_ACCENT }}
        >
          Import {toImport(plan, mode).toLocaleString("en-IN")} customer{toImport(plan, mode) === 1 ? "" : "s"}
        </button>
      </>
    ) : stage === "running" ? (
      <button
        type="button"
        onClick={() => {
          stopRef.current = true;
        }}
        className="rounded-xl px-4 py-2.5 font-semibold border border-hairline bg-surface-card"
        style={{ fontSize: 14, color: "var(--color-red-deep)" }}
      >
        Stop after this batch
      </button>
    ) : (
      <>
        <button
          type="button"
          onClick={() => {
            setStage("edit");
            setPlan(null);
            setOutcomes(null);
            setState(initialState());
            setPast([]);
            setFuture([]);
            setPage(0);
          }}
          className="rounded-xl px-4 py-2.5 font-semibold text-ink-soft border border-hairline bg-surface-card"
          style={{ fontSize: 14 }}
        >
          Import another file
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl px-5 py-2.5 text-white font-bold"
          style={{ fontSize: 14.5, background: KYC_ACCENT }}
        >
          Done
        </button>
      </>
    );

  return (
    <CenterDialog
      open
      title="Bulk Import — Customers"
      subtitle={
        stage === "edit"
          ? "Load the template, paste from Excel or type. Nothing is saved until you click Import on the preview."
          : stage === "preview"
            ? "Nothing is saved yet. Check what will happen, then click Import."
            : stage === "running"
              ? "Saving in batches. Keep this window open."
              : "Done. Download the report to keep a copy."
      }
      onClose={close}
      width={1560}
      accentBar={`linear-gradient(90deg, ${KYC_ACCENT} 0%, var(--color-indigo) 100%)`}
      footer={footer}
    >
      {error && <Notice tone="amber">{error}</Notice>}

      {stage === "preview" && plan && <PreviewPanel plan={plan} mode={mode} onMode={setMode} />}

      {stage === "running" && progress && <ProgressPanel progress={progress} />}

      {stage === "report" && outcomes && <ReportPanel outcomes={outcomes} />}

      {stage === "edit" && (
        <>
          {/* Toolbar */}
          <div className="flex items-center gap-2 flex-wrap">
            <ToolbarButton onClick={() => addRows(1)} icon={<Plus size={15} strokeWidth={2.6} />}>
              Add row
            </ToolbarButton>
            <AddColumnMenu shown={state.columns} onAdd={addColumn} onAddMany={addColumns} />
            <Toggle checked={onlyFilled} onChange={setOnlyFilled} label="Show only columns with data" />

            <span aria-hidden style={{ width: 1, height: 22, background: "var(--color-hairline)" }} />

            <ToolbarButton
              onClick={undo}
              disabled={past.length === 0}
              icon={<Undo2 size={15} strokeWidth={2.4} />}
            >
              Undo
            </ToolbarButton>
            <ToolbarButton
              onClick={redo}
              disabled={future.length === 0}
              icon={<Redo2 size={15} strokeWidth={2.4} />}
            >
              Redo
            </ToolbarButton>

            <span aria-hidden style={{ width: 1, height: 22, background: "var(--color-hairline)" }} />

            <ToolbarButton onClick={downloadTemplate} icon={<Download size={15} strokeWidth={2.4} />}>
              Download template
            </ToolbarButton>
            <ToolbarButton
              onClick={() => fileRef.current?.click()}
              icon={<Upload size={15} strokeWidth={2.4} />}
            >
              Upload file
            </ToolbarButton>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
              }}
            />

            <span className="ml-auto font-bold" style={{ fontSize: 14 }}>
              <span style={{ color: summary.filled > 0 ? "var(--color-green-deep)" : "var(--color-ink-subtle)" }}>
                {summary.filled.toLocaleString("en-IN")} row{summary.filled === 1 ? "" : "s"}
              </span>
              {summary.warned > 0 && (
                <span style={{ color: "var(--color-amber-deep)" }}>
                  {" "}· {summary.warned.toLocaleString("en-IN")} with values that will be left blank
                </span>
              )}
              {summary.blocked > 0 && (
                <span style={{ color: "var(--color-red-deep)" }}>
                  {" "}· {summary.blocked.toLocaleString("en-IN")} without Company
                </span>
              )}
            </span>
          </div>

          <p className="mt-3 text-[13px] text-ink-muted">
            Only Company is required. An amber cell is not valid: the row still imports and that
            one value is left blank. Arrow keys move between cells; Ctrl+Z undoes. Blank rows are
            ignored.
          </p>

          {headingProblems && (
            <div
              className="mt-4 rounded-chip px-3.5 py-3"
              style={{
                background: "color-mix(in srgb, var(--color-red) 8%, transparent)",
                border: "1px solid color-mix(in srgb, var(--color-red) 26%, transparent)",
              }}
            >
              <p className="font-bold text-[13.5px]" style={{ color: "var(--color-red-deep)" }}>
                That file was not loaded: its headings don&apos;t match the template.
              </p>
              <p className="mt-1 text-[12.5px] text-ink-soft">
                Use Download template and keep its 52 headings, in their order. Wrong columns:
              </p>
              <ul className="mt-1.5 text-[12.5px] text-ink-soft space-y-0.5 max-h-40 overflow-y-auto">
                {headingProblems.slice(0, 60).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {headingProblems.length > 60 && <li>…and {headingProblems.length - 60} more.</li>}
              </ul>
            </div>
          )}

          {/* The sheet */}
          <div
            className="mt-4 rounded-section border border-hairline overflow-auto"
            style={{ maxHeight: "56vh" }}
            onKeyDown={onGridKeyDown}
            onPaste={onGridPaste}
          >
            <table className="border-collapse" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th
                    className="sticky top-0 left-0 z-30 px-2 py-2.5"
                    style={{
                      width: ROW_NO_WIDTH,
                      minWidth: ROW_NO_WIDTH,
                      background: "var(--color-surface-soft)",
                      borderRight: "1px solid var(--color-hairline)",
                      borderBottom: "1px solid var(--color-hairline)",
                    }}
                  />
                  {shown.map((column) => (
                    <th
                      key={column.key}
                      className={`sticky top-0 ${column.key === "name" ? "z-30" : "z-20"} px-3 py-2.5 text-left align-middle`}
                      style={{
                        width: column.width,
                        minWidth: column.width,
                        background: "var(--color-surface-soft)",
                        borderRight: "1px solid var(--color-hairline)",
                        borderBottom: "1px solid var(--color-hairline)",
                        ...(column.key === "name" ? FROZEN_COMPANY : null),
                      }}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="uppercase font-bold tracking-[0.06em] text-ink-strong truncate"
                          style={{ fontSize: 11 }}
                          title={column.hint ?? column.label}
                        >
                          {column.label}
                          {column.required && (
                            <span style={{ color: "var(--color-red-deep)" }}> *</span>
                          )}
                        </span>
                        {!column.required && (
                          <button
                            type="button"
                            onClick={() => removeColumn(column.key)}
                            title={`Remove the ${column.label} column`}
                            className="ml-auto shrink-0 grid place-items-center rounded-full text-ink-subtle transition-colors hover:text-ink-strong hover:bg-surface-card"
                            style={{ width: 18, height: 18 }}
                          >
                            <X size={12} strokeWidth={2.6} />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, i) => {
                  const r = pageStart + i;
                  const problems = problemsOf(row, options);
                  const blocked = [...problems.values()].some((p) => p.blocking);
                  return (
                    <tr key={r}>
                      <td
                        className="sticky left-0 z-10 text-center align-middle"
                        style={{
                          background: blocked
                            ? "color-mix(in srgb, var(--color-red) 12%, var(--color-surface-soft))"
                            : "var(--color-surface-soft)",
                          borderRight: "1px solid var(--color-hairline)",
                          borderBottom: "1px solid var(--color-hairline)",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => removeRow(r)}
                          title="Remove this row"
                          className="w-full h-full px-2 py-2 font-semibold text-ink-subtle transition-colors hover:text-ink-strong"
                          style={{ fontSize: 12 }}
                        >
                          {state.rowNos[r] ?? r + 1}
                        </button>
                      </td>
                      {shown.map((column, c) => {
                        const p = problems.get(column.key);
                        return (
                          <SheetCell
                            key={column.key}
                            column={column}
                            value={row[column.key] ?? ""}
                            error={p?.blocking ? p.message : null}
                            warning={p && !p.blocking ? p.message : null}
                            rowFlagged={blocked}
                            tdStyle={column.key === "name" ? frozenCompanyCell(p, blocked) : undefined}
                            options={options}
                            onChange={(v) => setCell(r, column.key, v)}
                            onFocus={() => setActive({ r, c })}
                            registerRef={(el) => {
                              if (el) cellRefs.current.set(`${r}:${c}`, el);
                              else cellRefs.current.delete(`${r}:${c}`);
                            }}
                          />
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="mt-2 flex items-center justify-end gap-2 text-[13px] text-ink-soft">
              <span>
                Rows {(pageStart + 1).toLocaleString("en-IN")}–
                {(pageStart + pageRows.length).toLocaleString("en-IN")} of{" "}
                {state.rows.length.toLocaleString("en-IN")}
              </span>
              <ToolbarButton
                onClick={() => setPage(Math.max(0, Math.min(page, pages - 1) - 1))}
                disabled={pageStart === 0}
                icon={<ChevronLeft size={15} strokeWidth={2.4} />}
              >
                Previous
              </ToolbarButton>
              <ToolbarButton
                onClick={() => setPage(Math.min(pages - 1, Math.min(page, pages - 1) + 1))}
                disabled={pageStart + PAGE_SIZE >= state.rows.length}
                icon={<ChevronRight size={15} strokeWidth={2.4} />}
              >
                Next
              </ToolbarButton>
            </div>
          )}

          {/* What is wrong, row by row — the sheet flags, this explains. */}
          {problemList.length > 0 && (
            <div className="mt-3 rounded-chip border border-hairline bg-surface-soft px-3.5 py-3 max-h-40 overflow-y-auto">
              <p className="font-bold text-ink-strong" style={{ fontSize: 12.5 }}>
                To check{problemList.length >= 60 ? " (first 60)" : ""}
              </p>
              <ul className="mt-1.5 text-[12.5px] text-ink-soft space-y-0.5">
                {problemList.map((p, i) => (
                  <li key={`${p.rowNo}:${p.label}:${i}`}>
                    <strong>Row {p.rowNo}</strong> · {p.label} —{" "}
                    <span style={{ color: p.blocking ? "var(--color-red-deep)" : "var(--color-amber-deep)" }}>
                      {p.message}
                    </span>
                    {!p.blocking && " Will be left blank."}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </CenterDialog>
  );
}

/** Company stays in view while the sheet scrolls sideways, just right of the row numbers. */
const FROZEN_COMPANY: React.CSSProperties = {
  position: "sticky",
  left: ROW_NO_WIDTH,
  boxShadow: "1px 0 0 var(--color-hairline-strong)",
};

/** The frozen Company cell: opaque, so the columns scrolling under it don't show through, with the cell's own tint. */
function frozenCompanyCell(p: CellProblem | undefined, rowBlocked: boolean): React.CSSProperties {
  const tint = p?.blocking
    ? "color-mix(in srgb, var(--color-red) 11%, var(--color-surface-card))"
    : p
      ? "color-mix(in srgb, var(--color-amber) 16%, var(--color-surface-card))"
      : rowBlocked
        ? "color-mix(in srgb, var(--color-red) 5%, var(--color-surface-card))"
        : "var(--color-surface-card)";
  return { ...FROZEN_COMPANY, zIndex: 5, background: tint };
}

/** How many rows Import will save: new ones, plus already-saved ones when filling. */
function toImport(plan: ImportPlan, mode: "skip" | "fill"): number {
  return plan.counts.new + (mode === "fill" ? plan.counts.existing : 0);
}

/* ── Batches ─────────────────────────────────────────────────────────────── */

type Outgoing = { rowNo: number; values: SheetRow };

/** About 200 rows a batch, and never near the 1 MB a server call may carry. */
function cutBatches(rows: Outgoing[]): Outgoing[][] {
  const out: Outgoing[][] = [];
  let batch: Outgoing[] = [];
  let size = 0;
  for (const r of rows) {
    const n = JSON.stringify(r).length;
    if (batch.length > 0 && (batch.length >= IMPORT_BATCH_SIZE || size + n > MAX_BATCH_CHARS)) {
      out.push(batch);
      batch = [];
      size = 0;
    }
    batch.push(r);
    size += n;
  }
  if (batch.length > 0) out.push(batch);
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Send one batch. The server already retries a failed batch row by row; this
 * covers the call itself failing (a dropped connection, a timeout): its rows
 * are then sent one at a time. "Too many requests" waits and tries again.
 */
async function sendBatch(mode: "skip" | "fill", rows: Outgoing[]): Promise<RowOutcome[]> {
  const call = async (batch: Outgoing[]): Promise<RowOutcome[] | string> => {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await bulkImportClients({ mode, rows: batch });
        if (res.ok) return res.outcomes;
        const wait = /Too many .* (\d+)s/.exec(res.error);
        if (!wait) return res.error;
        await sleep((Number(wait[1]) + 1) * 1000);
      } catch (err) {
        return (err as Error).message || "The server did not answer.";
      }
    }
    return "The server is busy. Try these rows again in a minute.";
  };

  const first = await call(rows);
  if (typeof first !== "string") return first;
  if (rows.length === 1) {
    return [{ rowNo: rows[0]!.rowNo, company: rows[0]!.values.name ?? "", status: "failed", reason: first }];
  }
  const out: RowOutcome[] = [];
  for (const r of rows) {
    const one = await call([r]);
    out.push(
      ...(typeof one === "string"
        ? [{ rowNo: r.rowNo, company: r.values.name ?? "", status: "failed" as const, reason: one }]
        : one),
    );
  }
  return out;
}

/* ── Preview, progress, report ───────────────────────────────────────────── */

function Notice({ tone, children }: { tone: "amber" | "green"; children: React.ReactNode }) {
  const c = tone === "amber" ? "amber" : "green";
  return (
    <div
      className="mb-4 rounded-chip px-3.5 py-3 flex items-start gap-2.5"
      style={{
        background: `color-mix(in srgb, var(--color-${c}) 10%, transparent)`,
        border: `1px solid color-mix(in srgb, var(--color-${c}) 28%, transparent)`,
      }}
    >
      {tone === "amber" ? (
        <AlertTriangle size={16} strokeWidth={2.3} style={{ color: "var(--color-amber-deep)", marginTop: 1 }} />
      ) : (
        <CheckCircle2 size={16} strokeWidth={2.3} style={{ color: "var(--color-green-deep)", marginTop: 1 }} />
      )}
      <div className="text-[13.5px]" style={{ color: `var(--color-${c}-deep)` }}>
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "red" | "amber" | "green" }) {
  return (
    <div className="rounded-chip border border-hairline bg-surface-card px-3.5 py-2.5">
      <p className="uppercase font-bold tracking-[0.06em] text-ink-subtle" style={{ fontSize: 10.5 }}>
        {label}
      </p>
      <p
        className="mt-0.5 font-bold"
        style={{
          fontSize: 20,
          color: tone ? `var(--color-${tone}-deep)` : "var(--color-ink-strong)",
        }}
      >
        {value}
      </p>
    </div>
  );
}

const fmt = (n: number) => n.toLocaleString("en-IN");
const SHOW = 200;

const STAGE_LABEL = { complete: "Customer Master", draft: "KYC draft", recycled: "Recycle Bin" } as const;

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(count > 0 && count <= 30);
  if (count === 0) return null;
  return (
    <div className="mt-3 rounded-chip border border-hairline">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left font-bold text-ink-strong"
        style={{ fontSize: 13.5 }}
      >
        <ChevronDown
          size={15}
          strokeWidth={2.4}
          style={{ transform: open ? "none" : "rotate(-90deg)", transition: "transform 120ms" }}
        />
        {title}
        <span className="text-ink-muted font-semibold">({fmt(count)})</span>
      </button>
      {open && (
        <div className="px-3.5 pb-3 max-h-72 overflow-y-auto text-[12.5px] text-ink-soft">
          {children}
          {count > SHOW && (
            <p className="mt-2 text-ink-muted">
              Showing the first {SHOW}. Every row is in the report after the import.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function SmallTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          {head.map((h) => (
            <th
              key={h}
              className="text-left uppercase font-bold tracking-[0.06em] text-ink-subtle py-1.5 pr-3"
              style={{ fontSize: 10.5, borderBottom: "1px solid var(--color-hairline)" }}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i}>
            {cells.map((c, j) => (
              <td
                key={j}
                className="py-1.5 pr-3 align-top"
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
              >
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PreviewPanel({
  plan,
  mode,
  onMode,
}: {
  plan: ImportPlan;
  mode: "skip" | "fill";
  onMode: (m: "skip" | "fill") => void;
}) {
  const c = plan.counts;
  const cleared = plan.rows.flatMap((r) => r.cleared.map((x) => ({ r, x })));
  const blocked = plan.rows.filter((r) => r.action === "blocked");
  const repeats = plan.rows.filter((r) => r.action === "repeat");
  return (
    <div>
      <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))" }}>
        <Stat label="Rows" value={fmt(c.total)} />
        <Stat label="New customers" value={fmt(c.new)} tone="green" />
        <Stat label="Already saved" value={fmt(c.existing)} />
        <Stat label="Draft / Recycle Bin" value={fmt(c.held)} />
        <Stat label="Repeated in file" value={fmt(c.repeats)} />
        <Stat
          label="Duplicate GSTIN"
          value={`${fmt(c.duplicateGstinGroups)} group${c.duplicateGstinGroups === 1 ? "" : "s"} · ${fmt(c.duplicateGstinRows)}`}
          tone={c.duplicateGstinGroups > 0 ? "red" : undefined}
        />
        <Stat label="Missing GSTIN" value={fmt(c.missingGstin)} tone={c.missingGstin > 0 ? "amber" : undefined} />
        <Stat
          label="Invalid values"
          value={`${fmt(c.invalidValues)} in ${fmt(c.invalidRows)} row${c.invalidRows === 1 ? "" : "s"}`}
          tone={c.invalidValues > 0 ? "amber" : undefined}
        />
        <Stat label="Cannot import" value={fmt(c.blocked)} tone={c.blocked > 0 ? "red" : undefined} />
      </div>

      <div className="mt-4 rounded-chip border border-hairline bg-surface-soft px-3.5 py-3">
        <p className="font-bold text-ink-strong" style={{ fontSize: 13.5 }}>
          A company already in the Customer Master ({fmt(c.existing)} row{c.existing === 1 ? "" : "s"})
        </p>
        <div className="mt-2 flex flex-col gap-1.5 text-[13px] text-ink-soft">
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="radio" checked={mode === "skip"} onChange={() => onMode("skip")} className="mt-0.5" />
            <span>
              <strong className="text-ink-strong">Skip</strong> — leave the saved customer exactly as it is.
            </span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="radio" checked={mode === "fill"} onChange={() => onMode("fill")} className="mt-0.5" />
            <span>
              <strong className="text-ink-strong">Fill blank fields only</strong> — add what the file has
              where the saved customer is blank. A field that has a value is never changed; Yes/No
              fields are not touched; a contact, address or bank account is filled only when it is the
              same one.
            </span>
          </label>
        </div>
        <p className="mt-2 text-[12.5px] text-ink-muted">
          A company that exists as a KYC draft or in the Recycle Bin is always skipped, and never
          created a second time. A repeated GSTIN does not stop a row: it imports and is flagged
          Duplicate GSTIN in the Customer Master.
        </p>
      </div>

      <Section title="Matched to a saved company by name" count={plan.nameMatches.length}>
        <SmallTable
          head={["Row", "Name in the file", "Saved as", "Where", "What happens"]}
          rows={plan.nameMatches.slice(0, SHOW).map((m) => [
            m.rowNo,
            m.name,
            m.match.name,
            STAGE_LABEL[m.match.stage],
            m.match.stage !== "complete" ? "Skipped" : mode === "fill" ? "Blank fields filled" : "Skipped",
          ])}
        />
      </Section>

      <Section title="Duplicate GSTIN" count={plan.gstinGroups.length}>
        <SmallTable
          head={["GSTIN", "Rows in the file", "Also saved as"]}
          rows={plan.gstinGroups.slice(0, SHOW).map((g) => [
            <span key="g" className="font-mono">{g.gstin}</span>,
            g.rows.map((r) => `Row ${r.rowNo}: ${r.name}`).join(" · "),
            g.existing.map((e) => e.name).join(" · ") || "—",
          ])}
        />
      </Section>

      <Section title="Values that will be left blank" count={cleared.length}>
        <SmallTable
          head={["Row", "Company", "Column", "Value in the file", "Why"]}
          rows={cleared.slice(0, SHOW).map(({ r, x }) => [r.rowNo, r.values.name ?? "", x.label, x.value, x.reason])}
        />
      </Section>

      <Section title="Repeated in this file" count={repeats.length}>
        <SmallTable
          head={["Row", "Company", "Same as"]}
          rows={repeats.slice(0, SHOW).map((r) => [r.rowNo, r.values.name ?? "", `Row ${r.repeatOf}`])}
        />
      </Section>

      <Section title="Cannot be imported" count={blocked.length}>
        <SmallTable
          head={["Row", "Why"]}
          rows={blocked.slice(0, SHOW).map((r) => [r.rowNo, r.blocked ?? ""])}
        />
      </Section>
    </div>
  );
}

function ProgressPanel({ progress }: { progress: { done: number; total: number } }) {
  const pct = progress.total === 0 ? 100 : Math.round((progress.done / progress.total) * 100);
  return (
    <div className="py-6">
      <p className="font-bold text-ink-strong" style={{ fontSize: 15 }}>
        Saving… {fmt(progress.done)} of {fmt(progress.total)} rows ({pct}%)
      </p>
      <div
        className="mt-3 rounded-full overflow-hidden"
        style={{ height: 12, background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div style={{ width: `${pct}%`, height: "100%", background: KYC_ACCENT, transition: "width 200ms" }} />
      </div>
      <p className="mt-3 text-[13px] text-ink-muted">
        Rows are saved {IMPORT_BATCH_SIZE} at a time. If you stop, the batch being saved finishes and
        the rest is not sent.
      </p>
    </div>
  );
}

const STATUS_LABEL: Record<RowOutcome["status"], string> = {
  imported: "Imported",
  updated: "Updated",
  skipped: "Skipped",
  failed: "Failed",
};

function ReportPanel({ outcomes }: { outcomes: RowOutcome[] }) {
  const n = (s: RowOutcome["status"]) => outcomes.filter((o) => o.status === s).length;
  const notable = outcomes.filter((o) => o.status !== "imported" || (o.cleared?.length ?? 0) > 0);
  return (
    <div>
      <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))" }}>
        <Stat label="Imported" value={fmt(n("imported"))} tone="green" />
        <Stat label="Updated" value={fmt(n("updated"))} />
        <Stat label="Skipped" value={fmt(n("skipped"))} tone={n("skipped") > 0 ? "amber" : undefined} />
        <Stat label="Failed" value={fmt(n("failed"))} tone={n("failed") > 0 ? "red" : undefined} />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <ToolbarButton
          onClick={() => void downloadReport(outcomes)}
          icon={<FileSpreadsheet size={15} strokeWidth={2.4} />}
        >
          Download report (Excel)
        </ToolbarButton>
        <span className="text-[12.5px] text-ink-muted">
          Every row, with what happened to it and why.
        </span>
      </div>
      <Section title="Rows to look at" count={notable.length}>
        <SmallTable
          head={["Row", "Company", "Result", "Details", "Left blank"]}
          rows={notable.slice(0, SHOW).map((o) => [
            o.rowNo,
            o.company,
            STATUS_LABEL[o.status],
            o.reason ?? "",
            (o.cleared ?? []).map((x) => `${x.label}: ${x.value}`).join(" · "),
          ])}
        />
      </Section>
    </div>
  );
}

/** The report as an .xlsx, built here: nothing about it is sent anywhere. */
async function downloadReport(outcomes: RowOutcome[]) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const report = XLSX.utils.aoa_to_sheet([
    ["Row", "Company", "Result", "Details", "Fields filled", "Values left blank"],
    ...outcomes.map((o) => [
      o.rowNo,
      o.company,
      STATUS_LABEL[o.status],
      o.reason ?? "",
      (o.filled ?? []).join(", "),
      (o.cleared ?? []).map((x) => `${x.label}: ${x.value}`).join("; "),
    ]),
  ]);
  report["!cols"] = [{ wch: 7 }, { wch: 40 }, { wch: 10 }, { wch: 70 }, { wch: 40 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(wb, report, "Report");
  const blanks = XLSX.utils.aoa_to_sheet([
    ["Row", "Company", "Column", "Value in the file", "Why it was left blank"],
    ...outcomes.flatMap((o) => (o.cleared ?? []).map((x) => [o.rowNo, o.company, x.label, x.value, x.reason])),
  ]);
  blanks["!cols"] = [{ wch: 7 }, { wch: 40 }, { wch: 24 }, { wch: 40 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, blanks, "Values left blank");
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  XLSX.writeFile(wb, `customer-import-report-${stamp}.xlsx`);
}

/* ── Toolbar ─────────────────────────────────────────────────────────────── */

function ToolbarButton({
  onClick,
  disabled,
  icon,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-chip px-3 h-9 font-semibold text-ink-soft bg-surface-card border border-hairline transition-colors hover:border-hairline-strong hover:text-ink-strong disabled:opacity-40 disabled:hover:border-hairline disabled:hover:text-ink-soft"
      style={{ fontSize: 13.5 }}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * Add column — the ~40 client fields not currently in the sheet.
 *
 * Grouped and ordered the way the KYC form is, so finding a field means
 * thinking about the form you already know rather than reading an alphabetical
 * list of column names.
 */
function AddColumnMenu({
  shown,
  onAdd,
  onAddMany,
}: {
  shown: string[];
  onAdd: (key: string) => void;
  onAddMany: (keys: string[]) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const boxRef = React.useRef<HTMLDivElement>(null);
  useDismiss(boxRef, open, () => setOpen(false));

  const groups = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupedColumns()
      .map((g) => ({
        group: g.group,
        columns: g.columns.filter(
          (c) => !shown.includes(c.key) && (!q || c.label.toLowerCase().includes(q)),
        ),
      }))
      .filter((g) => g.columns.length > 0);
  }, [shown, query]);

  const remaining = groups.reduce((n, g) => n + g.columns.length, 0);

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={remaining === 0 && !query}
        className="inline-flex items-center gap-1.5 rounded-chip px-3 h-9 font-semibold border transition-colors disabled:opacity-40"
        style={{
          fontSize: 13.5,
          color: KYC_ACCENT,
          background: KYC_ACCENT_SOFT,
          borderColor: `color-mix(in srgb, ${KYC_ACCENT} 30%, transparent)`,
        }}
      >
        <Columns3 size={15} strokeWidth={2.4} />
        Add column
        <ChevronDown size={13} strokeWidth={2.6} />
      </button>

      {open && (
        <div
          className="absolute left-0 top-full mt-1.5 z-50 rounded-section border border-hairline bg-surface-card shadow-xl overflow-hidden"
          style={{ width: 300 }}
        >
          <div className="p-2" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search fields…"
              className="w-full rounded-chip px-2.5 h-8 bg-surface-soft border border-hairline text-[13px] text-ink-strong outline-none"
            />
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {groups.length === 0 && (
              <p className="px-3 py-3 text-[13px] text-ink-muted">
                Every client field is already in the sheet.
              </p>
            )}
            {groups.map((g) => (
              <div key={g.group}>
                <div className="px-3 pt-2 pb-1 flex items-center gap-2">
                  <p
                    className="uppercase font-bold tracking-[0.08em] text-ink-subtle"
                    style={{ fontSize: 10 }}
                  >
                    {g.group}
                  </p>
                  {/* Contact Details is eight columns and Address Details
                      seven. Picked one at a time, that is the tedium the
                      sheet exists to remove. */}
                  {g.columns.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        onAddMany(g.columns.map((c) => c.key));
                        setQuery("");
                      }}
                      className="ml-auto shrink-0 font-bold transition-opacity hover:opacity-70"
                      style={{ fontSize: 10.5, color: KYC_ACCENT }}
                    >
                      ADD ALL {g.columns.length}
                    </button>
                  )}
                </div>
                {g.columns.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => {
                      onAdd(c.key);
                      setQuery("");
                    }}
                    className="w-full text-left px-3 py-1.5 transition-colors hover:bg-surface-soft"
                  >
                    <span className="block font-semibold text-ink-strong" style={{ fontSize: 13 }}>
                      {c.label}
                    </span>
                    {c.hint && (
                      <span className="block text-ink-muted" style={{ fontSize: 11.5 }}>
                        {c.hint}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

