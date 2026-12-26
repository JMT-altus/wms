"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Upload } from "lucide-react";
import { CenterDialog } from "@/components/ui/center-dialog";
import { Toggle } from "@/components/admin/master/drawer";
import { KYC_ACCENT } from "@/components/forms/kyc/fields";
import { finishVendorImport, getVendorImportContext, importVendorRows, startVendorImport } from "@/app/(masters)/master-setup/vendor-master/actions";
import { VENDOR_TALLY_HEADINGS } from "@/lib/vendors/tally-headings";
import { GSTIN_PAIR_WARNING } from "@/lib/vendors/vendor-keys";
import {
  VENDOR_IMPORT_BATCH_SIZE,
  VENDOR_IMPORT_MAX_ROWS,
  checkVendorHeadings,
  outgoingRow,
  planVendorImport,
  readVendorWorkbook,
  type PlanContext,
  type SavedVendor,
  type VendorFileRow,
  type VendorRowOutcome,
} from "@/lib/vendors/vendor-import-plan";
import { VendorSheet, columnWidth, type SheetColumn } from "./vendor-sheet";

const BTN = "inline-flex items-center gap-1.5 rounded-chip px-3.5 h-10 text-[14px] font-semibold whitespace-nowrap disabled:opacity-50";
const NAME_INDEX = VENDOR_TALLY_HEADINGS.indexOf("$Name");
const GSTIN_INDEX = VENDOR_TALLY_HEADINGS.indexOf("$_PartyGSTIN");
const ALL_COLUMNS: SheetColumn[] = VENDOR_TALLY_HEADINGS.map((h, index) => ({ heading: h, index, width: columnWidth(h) })).filter((c) => c.index !== NAME_INDEX);

type Stage = { kind: "pick"; error?: string; problems?: string[] } | { kind: "loading" } | { kind: "sheet" } | { kind: "importing"; done: number; total: number } | { kind: "report" };

interface Ctx {
  saved: SavedVendor[];
  gstTypes: string[];
  customerGstins: string[];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Bulk Import, as the Customer Master's: pick a file, see every row and column in a sheet with the preview beside it,
 * choose what happens to vendors already saved, Import, read the report. Nothing is saved until Import. Up to 5,000
 * rows, sent in batches with a progress bar; the server cleans and matches every row again.
 */
export function VendorBulkImport({ gstTypes }: { gstTypes: readonly string[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [stage, setStage] = React.useState<Stage>({ kind: "pick" });
  const [fileName, setFileName] = React.useState("");
  const [rows, setRows] = React.useState<VendorFileRow[]>([]);
  const [ctx, setCtx] = React.useState<Ctx | null>(null);
  const [mode, setMode] = React.useState<"skip" | "fill">("skip");
  const [onlyWithData, setOnlyWithData] = React.useState(false);
  const [outcomes, setOutcomes] = React.useState<VendorRowOutcome[]>([]);
  const [showDetails, setShowDetails] = React.useState<"" | "gstin" | "name" | "notes">("");

  const plan = React.useMemo(() => {
    if (!ctx) return null;
    const planCtx: PlanContext = { gstTypes: ctx.gstTypes, saved: ctx.saved, customerGstins: new Set(ctx.customerGstins) };
    return planVendorImport(rows, planCtx);
  }, [rows, ctx]);
  const plannedByRow = React.useMemo(() => new Map((plan?.rows ?? []).map((p) => [p.rowNo, p])), [plan]);
  const notesByRow = React.useMemo(() => {
    const m = new Map<number, Map<string, string>>();
    for (const n of plan?.notes ?? []) {
      if (n.note.kind !== "blank") continue;
      const inner = m.get(n.rowNo) ?? new Map<string, string>();
      inner.set(n.note.heading, `${n.note.label} ${n.note.reason}; left blank, the text is kept in As imported.`);
      m.set(n.rowNo, inner);
    }
    return m;
  }, [plan]);
  const columns = React.useMemo(() => {
    if (!onlyWithData || !plan) return ALL_COLUMNS;
    const filled = new Set(plan.filledHeadings);
    return ALL_COLUMNS.filter((c) => filled.has(c.heading));
  }, [onlyWithData, plan]);

  function reset() {
    setStage({ kind: "pick" });
    setRows([]);
    setCtx(null);
    setOutcomes([]);
    setFileName("");
    setShowDetails("");
  }

  async function pick(file: File) {
    setStage({ kind: "loading" });
    setFileName(file.name);
    try {
      const XLSX = await import("xlsx");
      const read = readVendorWorkbook(XLSX, await file.arrayBuffer());
      if ("error" in read) return setStage({ kind: "pick", error: read.error });
      const problems = checkVendorHeadings(read.headings);
      if (problems.length > 0) return setStage({ kind: "pick", error: "This file's headings are not the template's, so it was not read. Download the template and keep its headings as they are.", problems });
      if (read.rows.length === 0) return setStage({ kind: "pick", error: "The Vendors sheet has no rows below its headings." });
      if (read.rows.length > VENDOR_IMPORT_MAX_ROWS) return setStage({ kind: "pick", error: `The file has ${read.rows.length.toLocaleString("en-IN")} rows; up to ${VENDOR_IMPORT_MAX_ROWS.toLocaleString("en-IN")} can be imported at once.` });
      const res = await getVendorImportContext({ gstins: read.rows.map((r) => r.cells[GSTIN_INDEX] ?? "").filter(Boolean) });
      if (!res.ok) return setStage({ kind: "pick", error: res.error });
      setCtx({ saved: res.saved, gstTypes: res.gstTypes.length ? res.gstTypes : [...gstTypes], customerGstins: res.customerGstins });
      setRows(read.rows);
      setStage({ kind: "sheet" });
    } catch {
      setStage({ kind: "pick", error: "That file could not be read. Save it as .xlsx and try again." });
    }
  }

  const edit = React.useCallback((rowNo: number, index: number, value: string) => {
    setRows((all) => all.map((r) => (r.rowNo === rowNo ? { ...r, cells: Object.assign([...r.cells], { [index]: value }) } : r)));
  }, []);

  const toSend = plan ? plan.rows.filter((p) => p.action === "new" || (p.action === "existing" && mode === "fill")) : [];

  async function runImport() {
    if (!plan) return;
    const byNo = new Map(rows.map((r) => [r.rowNo, r]));
    const local: VendorRowOutcome[] = plan.rows
      .filter((p) => !toSend.includes(p))
      .map((p) => ({
        rowNo: p.rowNo,
        name: p.name,
        outcome: p.action === "blocked" ? "blocked" : p.action === "repeat" ? "repeat" : "skipped",
        vendorId: p.match?.id ?? null,
        code: p.match?.code ?? null,
        detail: p.action === "existing" ? `Already saved as ${p.match?.name}${p.match?.code ? ` (${p.match.code})` : ""}.` : (p.reason ?? ""),
      }));
    if (toSend.length === 0) {
      setOutcomes(local);
      setStage({ kind: "report" });
      return;
    }
    setStage({ kind: "importing", done: 0, total: toSend.length });
    const got: VendorRowOutcome[] = [];
    try {
      const started = await startVendorImport({ fileName: fileName || "vendors.xlsx", mode, totalRows: toSend.length });
      if (!started.ok) {
        toast.error(started.error);
        setStage({ kind: "sheet" });
        return;
      }
      for (let i = 0; i < toSend.length; i += VENDOR_IMPORT_BATCH_SIZE) {
        const part = toSend.slice(i, i + VENDOR_IMPORT_BATCH_SIZE);
        const payload = { batchId: started.batchId, rows: part.map((p) => outgoingRow(byNo.get(p.rowNo)!)) };
        let res = await importVendorRows(payload);
        for (let tries = 0; !res.ok && /too many/i.test(res.error) && tries < 8; tries++) {
          await wait(8000);
          res = await importVendorRows(payload);
        }
        if (!res.ok) {
          for (const p of toSend.slice(i)) got.push({ rowNo: p.rowNo, name: p.name, outcome: "failed", vendorId: null, code: null, detail: `Not imported: ${res.error}` });
          break;
        }
        got.push(...res.outcomes);
        setStage({ kind: "importing", done: Math.min(toSend.length, i + part.length), total: toSend.length });
      }
      await finishVendorImport(started.batchId);
    } catch {
      const seen = new Set(got.map((o) => o.rowNo));
      for (const p of toSend) if (!seen.has(p.rowNo)) got.push({ rowNo: p.rowNo, name: p.name, outcome: "failed", vendorId: null, code: null, detail: "Not imported: the server could not be reached." });
    }
    setOutcomes([...got, ...local].sort((a, b) => a.rowNo - b.rowNo));
    setStage({ kind: "report" });
    router.refresh();
  }

  const counts = plan?.counts;
  const tally = (o: VendorRowOutcome["outcome"]) => outcomes.filter((x) => x.outcome === o).length;

  function downloadReport() {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = ["Row,Vendor,Outcome,Vendor Code,Detail", ...outcomes.map((o) => [o.rowNo, esc(o.name), o.outcome, o.code ?? "", esc(o.detail)].join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `vendor-import-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const stat = (label: string, value: React.ReactNode, tone?: string) => (
    <div className="rounded-lg border border-hairline px-2.5 py-1.5 bg-surface-card">
      <div className="text-ink-muted font-semibold" style={{ fontSize: 11 }}>
        {label}
      </div>
      <div className="font-black tabular-nums" style={{ fontSize: 16, color: tone }}>
        {value}
      </div>
    </div>
  );
  const n = (x: number) => x.toLocaleString("en-IN");

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${BTN} text-ink-soft bg-surface-card border border-hairline hover:border-hairline-strong hover:text-ink-strong`} title="Import vendors from the 463-column Tally template">
        <Upload size={15} strokeWidth={2.3} />
        Bulk Import
      </button>
      {open && (
        <CenterDialog
          open
          title="Bulk Import vendors"
          subtitle={fileName ? `${fileName}${counts ? ` · ${n(counts.rows)} rows` : ""}` : "The Vendor import template: 463 Tally headings, only $Name required."}
          width={1440}
          accentBar={KYC_ACCENT}
          onClose={() => {
            if (stage.kind === "importing") return;
            setOpen(false);
            reset();
          }}
          footer={
            stage.kind === "sheet" && plan ? (
              <>
                <span className="mr-auto text-ink-muted" style={{ fontSize: 12.5 }}>
                  Nothing is saved until Import. {n(counts!.new)} new{mode === "fill" ? `, ${n(counts!.existing)} already saved (blank fields filled)` : `, ${n(counts!.existing)} already saved (skipped)`}, {n(counts!.repeats)} repeats, {n(counts!.blocked)} cannot be imported.
                </span>
                <button type="button" onClick={reset} className={`${BTN} text-ink-soft bg-surface-card border border-hairline`}>
                  Pick another file
                </button>
                <button type="button" onClick={() => void runImport()} disabled={toSend.length === 0} className={`${BTN} text-white`} style={{ background: KYC_ACCENT }}>
                  Import {n(toSend.length)} row{toSend.length === 1 ? "" : "s"}
                </button>
              </>
            ) : stage.kind === "report" ? (
              <>
                <button type="button" onClick={downloadReport} className={`${BTN} text-ink-soft bg-surface-card border border-hairline mr-auto`}>
                  <Download size={15} strokeWidth={2.3} />
                  Download report
                </button>
                <button type="button" onClick={() => { setOpen(false); reset(); }} className={`${BTN} text-white`} style={{ background: KYC_ACCENT }}>
                  Done
                </button>
              </>
            ) : undefined
          }
        >
          {stage.kind === "pick" && (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col items-center justify-center gap-2 rounded-section border-2 border-dashed border-hairline-strong py-10 cursor-pointer hover:bg-surface-soft">
                <Upload size={22} strokeWidth={2.2} className="text-ink-soft" />
                <span className="font-semibold text-ink-strong" style={{ fontSize: 14 }}>
                  Pick the filled template (.xlsx, .xls or .csv)
                </span>
                <span className="text-ink-muted" style={{ fontSize: 12.5 }}>
                  Up to {n(VENDOR_IMPORT_MAX_ROWS)} rows. The headings must be the template&apos;s 463, in order. Empty columns are fine.
                </span>
                <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])} />
              </label>
              {stage.error && (
                <div className="rounded-section px-3.5 py-2.5" style={{ background: "var(--color-red-bg)", color: "var(--color-red-deep)", fontSize: 13 }}>
                  <p className="font-semibold">{stage.error}</p>
                  {stage.problems && (
                    <ul className="mt-1.5 list-disc pl-5 max-h-60 overflow-auto">
                      {stage.problems.slice(0, 200).map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                      {stage.problems.length > 200 && <li>…and {n(stage.problems.length - 200)} more.</li>}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {stage.kind === "loading" && <p className="text-ink-muted py-8 text-center">Reading the file…</p>}

          {stage.kind === "importing" && (
            <div className="py-8 flex flex-col gap-3 items-center">
              <p className="font-semibold text-ink-strong">
                Importing… {n(stage.done)} of {n(stage.total)} rows
              </p>
              <div className="w-full max-w-xl h-3 rounded-pill bg-surface-soft overflow-hidden" role="progressbar" aria-valuenow={stage.done} aria-valuemax={stage.total}>
                <div className="h-full" style={{ width: `${Math.round((stage.done / Math.max(1, stage.total)) * 100)}%`, background: KYC_ACCENT, transition: "width .3s" }} />
              </div>
              <p className="text-ink-muted" style={{ fontSize: 12.5 }}>
                Keep this window open until it finishes.
              </p>
            </div>
          )}

          {stage.kind === "sheet" && plan && counts && (
            <div className="flex flex-col gap-3">
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))" }}>
                {stat("Rows", n(counts.rows))}
                {stat("New vendors", n(counts.new), "var(--color-green-deep, #166534)")}
                {stat("Already saved", n(counts.existing))}
                {stat("Repeats in file", n(counts.repeats), counts.repeats ? "var(--color-amber-deep)" : undefined)}
                {stat("Cannot import", n(counts.blocked), counts.blocked ? "var(--color-red-deep)" : undefined)}
                {stat("Columns with data", `${n(counts.columnsWithData)} of ${n(counts.columns)}`)}
                {stat("GSTIN filled / blank", `${n(counts.withGstin)} / ${n(counts.withoutGstin)}`)}
                {stat("GSTIN pending", n(counts.gstinPending))}
                {stat("Duplicate GSTIN", `${n(counts.dupGstinGroups)} grp · ${n(counts.dupGstinVendors)}`, counts.dupGstinGroups ? "var(--color-red-deep)" : undefined)}
                {stat("Possible duplicate", `${n(counts.possibleGroups)} grp · ${n(counts.possibleVendors)}`, counts.possibleGroups ? "var(--color-amber-deep)" : undefined)}
                {stat("Valid PAN / other", `${n(counts.validPan)} / ${n(counts.panOtherText)}`)}
                {stat("State", n(counts.state))}
                {stat("Credit days", n(counts.creditDays))}
                {stat("Address", n(counts.address))}
                {stat("Pin valid / not", `${n(counts.pinValid)} / ${n(counts.pinInvalid)}`)}
                {stat("Contact / Mobile", `${n(counts.contactName)} / ${n(counts.mobile)}`)}
                {stat("Phone / Fax", `${n(counts.phone)} / ${n(counts.fax)}`)}
                {stat("Email valid / filled", `${n(counts.emailValid)} / ${n(counts.emailFilled)}`)}
                {stat("Bank account / name", `${n(counts.bankAccount)} / ${n(counts.bankName)}`)}
                {stat("Tally ID (distinct)", `${n(counts.tallyId)} (${n(counts.tallyIdDistinct)})`)}
                {stat("Also a customer", n(counts.alsoCustomer))}
                {stat("Values left blank", n(counts.leftBlank), counts.leftBlank ? "var(--color-amber-deep)" : undefined)}
              </div>

              {counts.dupGstinGroups > 0 && (
                <p className="rounded-section px-3.5 py-2" style={{ background: "var(--color-red-bg)", color: "var(--color-red-deep)", fontSize: 13 }}>
                  <strong>Duplicate GSTIN:</strong> {n(counts.dupGstinGroups)} group{counts.dupGstinGroups === 1 ? "" : "s"}. {GSTIN_PAIR_WARNING} They are imported and flagged.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2" style={{ fontSize: 13 }}>
                <span className="font-semibold text-ink-strong">Vendors already saved:</span>
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" checked={mode === "skip"} onChange={() => setMode("skip")} /> Skip them
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" checked={mode === "fill"} onChange={() => setMode("fill")} /> Fill their blank fields only (nothing saved is overwritten)
                </label>
                <span className="ml-auto inline-flex items-center gap-4">
                  {(["gstin", "name", "notes"] as const).map((k) => (
                    <button key={k} type="button" className="underline-offset-2 hover:underline font-semibold" style={{ color: KYC_ACCENT }} onClick={() => setShowDetails((v) => (v === k ? "" : k))}>
                      {k === "gstin" ? "Duplicate GSTIN groups" : k === "name" ? "Possible duplicate groups" : "Values left blank"}
                    </button>
                  ))}
                  <Toggle checked={onlyWithData} onChange={setOnlyWithData} label="Show only columns with data" />
                </span>
              </div>

              {showDetails && (
                <div className="rounded-section border border-hairline p-3 max-h-56 overflow-auto" style={{ fontSize: 12.5 }}>
                  {showDetails === "notes" ? (
                    plan.notes.length === 0 ? (
                      <p className="text-ink-muted">Every value was usable.</p>
                    ) : (
                      <ul className="flex flex-col gap-0.5">
                        {plan.notes.slice(0, 1000).map((x, i) => (
                          <li key={i}>
                            Row {x.rowNo} · {x.name}: {x.note.label} ({x.note.heading}) {x.note.reason}
                            {x.note.kind === "blank" ? " — left blank; the text is kept in As imported." : "."}
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (showDetails === "gstin" ? plan.gstinGroups : plan.nameGroups).length === 0 ? (
                    <p className="text-ink-muted">None.</p>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {(showDetails === "gstin" ? plan.gstinGroups : plan.nameGroups).map((g) => (
                        <li key={g.key}>
                          <span className="font-mono text-ink-muted">{g.key}</span>: {g.rows.map((r) => `row ${r.rowNo} ${r.name}`).join(", ")}
                          {g.saved.length > 0 ? `; saved: ${g.saved.map((s) => (s.code ? `${s.name} (${s.code})` : s.name)).join(", ")}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <VendorSheet rows={rows} columns={columns} nameIndex={NAME_INDEX} plannedByRow={plannedByRow} notesByRow={notesByRow} onEdit={edit} />
              <p className="text-ink-muted" style={{ fontSize: 12 }}>
                Double-click a cell (or press Enter) to correct it here; the preview updates as you type. Amber cells hold a value that is not valid and will be left blank, its text kept in As imported.
              </p>
            </div>
          )}

          {stage.kind === "report" && (
            <div className="flex flex-col gap-3">
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
                {stat("Created", n(tally("created")), "var(--color-green-deep, #166534)")}
                {stat("Blank fields filled", n(tally("filled")))}
                {stat("Skipped (already saved)", n(tally("skipped")))}
                {stat("Repeats in file", n(tally("repeat")))}
                {stat("Cannot import", n(tally("blocked")), tally("blocked") ? "var(--color-red-deep)" : undefined)}
                {stat("Failed", n(tally("failed")), tally("failed") ? "var(--color-red-deep)" : undefined)}
              </div>
              <div className="rounded-section border border-hairline overflow-auto" style={{ maxHeight: 420 }}>
                <table className="w-full border-collapse" style={{ fontSize: 12.5 }}>
                  <thead className="sticky top-0 bg-surface-soft">
                    <tr className="text-left">
                      <th className="px-2 py-1.5">Row</th>
                      <th className="px-2 py-1.5">Vendor</th>
                      <th className="px-2 py-1.5">Outcome</th>
                      <th className="px-2 py-1.5">Code</th>
                      <th className="px-2 py-1.5">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outcomes.slice(0, 2000).map((o) => (
                      <tr key={o.rowNo} style={{ borderTop: "1px solid var(--color-hairline)" }}>
                        <td className="px-2 py-1 tabular-nums">{o.rowNo}</td>
                        <td className="px-2 py-1">{o.name}</td>
                        <td className="px-2 py-1 font-semibold" style={{ color: o.outcome === "failed" || o.outcome === "blocked" ? "var(--color-red-deep)" : undefined }}>
                          {o.outcome}
                        </td>
                        <td className="px-2 py-1 font-mono">{o.code ?? ""}</td>
                        <td className="px-2 py-1">{o.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {outcomes.length > 2000 && <p className="px-2 py-1.5 text-ink-muted">Showing the first 2,000 rows; the downloaded report has all {n(outcomes.length)}.</p>}
              </div>
            </div>
          )}
        </CenterDialog>
      )}
    </>
  );
}
